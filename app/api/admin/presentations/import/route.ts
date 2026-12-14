import { unlink } from "node:fs/promises";
import path from "node:path";
import { Types } from "mongoose";
import { revalidatePath } from "next/cache";
import { checkPermission } from "@/lib/access";
import { createPresentation } from "@/lib/presentation-storage";
import { getSession } from "@/lib/session";
import { connectDB } from "@/lib/db";
import { Zine, MediaAsset, Presentation } from "@/lib/models";
import { storeUpload, generateThumbnail, ADMIN_MEDIA_MIME_TYPES } from "@/lib/media-upload";
import { newSlide, normalizeDeck, resizeDeck, type Slide } from "@/lib/presentation";
import { PDF_PAGE_SIZES, pdfDeckSize, pdfPageSlide, type PdfPageSize } from "@/lib/pdf-import-layout";
import { MAX_PDF_BYTES, PdfImportError, renderPdfSlides } from "@/lib/pdf-presentation";
import { isAllowedRequestOrigin } from "@/lib/request-origin";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in to import a presentation." }, { status: 401 });
  if (!await checkPermission(session, "publications.manage"))
    return Response.json({ error: "You do not have permission to create presentations." }, { status: 403 });

  if (!isAllowedRequestOrigin(request, process.env.NEXT_PUBLIC_SITE_URL)) {
    console.warn("PDF import origin rejected", {
      origin: request.headers.get("origin"), requestOrigin: new URL(request.url).origin,
    });
    return Response.json({ error: "Invalid request origin. Open the admin using the configured site URL, or ask the administrator to check NEXT_PUBLIC_SITE_URL." }, { status: 403 });
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (contentLength > MAX_PDF_BYTES + 1024 * 1024)
    return Response.json({ error: "Choose a PDF smaller than 50 MB." }, { status: 413 });

  let form: FormData;
  try { form = await request.formData(); }
  catch { return Response.json({ error: "Choose a PDF file to import." }, { status: 400 }); }
  const file = form.get("pdf");
  if (!(file instanceof File) || !file.size)
    return Response.json({ error: "Choose a PDF file to import." }, { status: 400 });
  if (file.size > MAX_PDF_BYTES)
    return Response.json({ error: "Choose a PDF smaller than 50 MB." }, { status: 413 });
  const title = (String(form.get("title") || "").trim() || file.name.replace(/\.pdf$/i, "") || "Imported PDF").slice(0, 200);
  const pageSize = String(form.get("pageSize") || "original");
  if (!Object.hasOwn(PDF_PAGE_SIZES, pageSize))
    return Response.json({ error: "Choose a supported page size." }, { status: 400 });
  const mode = String(form.get("mode") || "image");
  if (mode !== "image" && mode !== "editable")
    return Response.json({ error: "Choose a supported import mode." }, { status: 400 });
  const id = String(new Types.ObjectId());
  const assetIds: Types.ObjectId[] = [];
  const files: string[] = [];
  const slides: Slide[] = [];
  let size = pdfDeckSize(pageSize as PdfPageSize, { width: 1920, height: 1080 });
  let saved = false;
  const warnings: string[] = [];
  let convertedPages = 0;
  const blocks = { text: 0, shapes: 0, images: 0 };
  try {
    await connectDB();
    async function saveImage(png: Buffer, width: number, height: number, label: string) {
      const stored = await storeUpload(new File([new Uint8Array(png)], `${title}-${label}.png`, { type: "image/png" }), "media", ADMIN_MEDIA_MIME_TYPES);
      files.push(stored.absolutePath);
      const thumbnail = await generateThumbnail(stored.absolutePath, stored.fileName);
      if (thumbnail) files.push(path.join(process.cwd(), "public", thumbnail.thumbnailUrl));
      const assetId = new Types.ObjectId();
      assetIds.push(assetId);
      await MediaAsset.create({
        _id: assetId, uploadedBy: session!.userId, uploadSource: "publications",
        filename: stored.fileName, fileName: stored.fileName, url: stored.url,
        thumbnailUrl: thumbnail?.thumbnailUrl ?? "", width, height,
        originalName: stored.originalName, mimeType: stored.mimeType, size: stored.size,
        title: `${title} — ${label}`, alt: `${title}, ${label.toLowerCase()}`,
        mediaType: "image", provider: "local",
        usage: [{ kind: "publication", refId: id, label: title }],
      });
      return { url: stored.url, id: String(assetId), alt: `${title}, ${label.toLowerCase()}` };
    }
    await renderPdfSlides(new Uint8Array(await file.arrayBuffer()), async (page) => {
      if (page.number === 1) {
        size = pdfDeckSize(pageSize as PdfPageSize, page);
      }
      if (page.editable && !page.editable.fallbackReason) {
        const slide = { ...newSlide(), name: `Page ${page.number}`, objects: page.editable.objects.map(entry => entry.object) };
        for (const [index, entry] of page.editable.objects.entries()) {
          if (entry.object.type === "text") blocks.text++;
          else if (entry.object.type === "image") blocks.images++;
          else blocks.shapes++;
          request.signal.throwIfAborted();
          if (!entry.png) continue;
          const media = await saveImage(entry.png, entry.pixelWidth!, entry.pixelHeight!, `Page ${page.number} image ${index + 1}`);
          entry.object.mediaUrl = media.url; entry.object.mediaId = media.id; entry.object.alt = media.alt;
        }
        slide.notes = page.editable.warnings.join("\n");
        const resized = resizeDeck({ title, aspect: "custom", pageUnit: "px", customWidth: page.width, customHeight: page.height, slides: [slide] }, size, true);
        slides.push(resized.slides[0]);
        convertedPages++;
        warnings.push(...page.editable.warnings.map(warning => `Page ${page.number}: ${warning}`));
      } else {
        const media = await saveImage(page.png, page.width, page.height, `Page ${page.number}`);
        const slide = pdfPageSlide(page, size, media);
        if (page.editable?.fallbackReason) {
          slide.notes = `Imported as a page image: ${page.editable.fallbackReason}.`;
          warnings.push(`Page ${page.number}: ${slide.notes}`);
        }
        slides.push(slide);
      }
    }, request.signal, pageSize.endsWith("-4k") ? 3840 : 2560, mode);
    request.signal.throwIfAborted();
    const deck = normalizeDeck({ title, ...size, slides });
    await createPresentation(deck, id);
    saved = true;
    try { revalidatePath("/admin/presentations"); }
    catch (error) { console.error("PDF import cache refresh failed", { importId: id, error }); }
    return Response.json({ id, pages: slides.length, convertedPages, fallbackPages: mode === "editable" ? slides.length - convertedPages : 0, blocks, warnings }, { status: 201 });
  } catch (error) {
    console.error("PDF import failed", { importId: id, pagesRendered: slides.length, error });
    if (!saved) {
      const cleanup = await Promise.allSettled([
        Presentation.deleteOne({ _id: id }),
        Zine.deleteOne({ _id: id }),
        MediaAsset.deleteMany({ _id: { $in: assetIds } }),
        ...files.map((filePath) => unlink(filePath)),
      ]);
      for (const result of cleanup) if (result.status === "rejected")
        console.error("PDF import cleanup failed", { importId: id, error: result.reason });
    }
    return Response.json({ error: error instanceof PdfImportError ? error.message : `The PDF could not be imported. Reference: ${id}.`, importId: id }, { status: error instanceof PdfImportError ? 400 : 500 });
  }
}
