import { chromium } from "@playwright/test";
import { protectedMediaUrl } from "../lib/protected-media-url";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, unlink, readdir } from "node:fs/promises";
import path from "node:path";
import { jsPDF } from "jspdf";
import { createCanvas } from "@napi-rs/canvas";
import { SignJWT } from "jose";
import mongoose from "mongoose";
import { allPermissions } from "../lib/permissions";
import { convertPublication } from "../lib/publication-migration";
import { createPublicationBlock, createPublicationPage, createTable } from "../lib/publication-layout";

async function main() {
  // A disposable local database; never reuse the configured content database.
  const database = `aperture_presentation_test_${Date.now()}`;
  const uri = `mongodb://127.0.0.1:27017/${database}`;
  const secret = randomBytes(32).toString("hex");
  const port = 3187;
  const baseURL = `http://localhost:${port}`;
  process.env.MONGODB_URI = uri;
  const { Zine, Presentation, Role, User, MediaAsset, CustomShape } = await import("../lib/models");
  await mongoose.connect(uri);
  await CustomShape.create({ name: "Test triangle", slug: "test-triangle", viewBox: "0 0 100 100", paths: ["M50 0 L100 100 L0 100 Z"] });
  const role = await Role.create({ name: "Test administrator", slug: "administrator", kind: "management", permissions: allPermissions });
  const user = await User.create({ email: "presentation-test@example.invalid", name: "Presentation test", passwordHash: "unused", roleIds: [role._id], membershipStatus: "active", emailVerifiedAt: new Date() });
  const block = { ...createPublicationBlock("richText"), id: "intro", html: "<p>Converted publication</p>", x: 100, y: 100, clickAction: "page" as const, clickTarget: "appendix" };
  const table = { ...createPublicationBlock("table"), id: "table", x: 100, y: 250, table: createTable(2, 2) };
  table.table.cells[0][0].block.html = "<p>Retained table</p>";
  const source = await Zine.create({ title: "Converted fixture", slug: "converted-fixture", kind: "zine", status: "published", visibility: { mode: "public" }, pages: [
    { ...createPublicationPage(), id: "first", blocks: [block, table] },
    { ...createPublicationPage(), id: "second", blocks: [{ ...block, id: "second-text", html: "<p>Second page</p>", clickAction: "none" }] },
    { ...createPublicationPage(), id: "appendix", hidden: true, showBack: true, backLabel: "Return", blocks: [{ ...block, id: "hidden-text", html: "<p>Linked appendix</p>", clickAction: "none" }] },
  ] });
  const converted = convertPublication(source.toObject());
  await Presentation.create({ _id: source._id, deck: converted.deck, published: converted.deck });
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    env: { ...process.env, MONGODB_URI: uri, SESSION_SECRET: secret, SEED_ADMIN_EMAIL: "", SEED_ADMIN_PASSWORD: "" },
    stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  let logs = "";
  child.stdout?.on("data", chunk => { logs += chunk; });
  child.stderr?.on("data", chunk => { logs += chunk; });
  let browser;
  try {
    for (let i = 0; i < 60; i++) {
      try { await fetch(`${baseURL}/login`); break; } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
    }
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const token = await new SignJWT({ userId: String(user._id), email: user.email, name: "Presentation test", mustChangePassword: false }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(secret));
    await context.addCookies([{ name: "aperture_session", value: token, url: baseURL }]);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("dialog", dialog => void dialog.accept());
    await page.goto(`${baseURL}/admin/publications/${source._id}/edit`);
    await page.waitForURL("**/admin/presentations/*/edit");
    await page.getByLabel("Presentation title", { exact: true }).waitFor();
    const stale = await context.newPage();
    stale.on("dialog", dialog => void dialog.accept());
    await stale.goto(`${baseURL}/admin/presentations/${source._id}/edit`);
    await stale.getByLabel("Presentation title", { exact: true }).waitFor();
    await mkdir("backups/test-artifacts", { recursive: true });
    await page.screenshot({ path: "backups/test-artifacts/presentation-editor.png", fullPage: true });
    await page.getByLabel("Presentation title", { exact: true }).fill("Changed draft");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Presentation saved." }).waitFor();
    const saved = await Presentation.findById(source._id).lean<any>();
    assert.equal(saved.deck.title, "Changed draft");
    assert.equal(saved.published.title, "Converted fixture");
    await stale.getByLabel("Presentation title", { exact: true }).fill("Stale overwrite");
    await stale.getByRole("button", { name: "Save", exact: true }).click();
    await stale.getByRole("status").filter({ hasText: "changed in another window" }).waitFor();
    assert.equal((await Presentation.findById(source._id).lean<any>()).deck.title, "Changed draft");
    await stale.close();
    const publicPage = await browser.newPage();
    await publicPage.goto(`${baseURL}/zines/converted-fixture`);
    await publicPage.locator('[data-active="true"]').getByText("Retained table").waitFor();
    await publicPage.getByRole("button", { name: "Next page", exact: true }).click();
    await publicPage.locator('[data-active="true"]').getByText("Second page").waitFor();
    assert.equal(await publicPage.getByRole("button", { name: "Next page", exact: true }).isDisabled(), true);
    await publicPage.getByRole("button", { name: "Previous page", exact: true }).click();
    await publicPage.locator('[data-active="true"]').getByText("Converted publication").click();
    await publicPage.locator('[data-active="true"]').getByText("Linked appendix").waitFor();
    await publicPage.getByRole("button", { name: "Return", exact: true }).click();
    await publicPage.locator('[data-active="true"]').getByText("Retained table").waitFor();
    await publicPage.screenshot({ path: "backups/test-artifacts/presentation-player.png", fullPage: true });
    // Same identity guard protects the new public route and the old slug route.
    await Zine.updateOne({ _id: source._id }, { $set: { visibility: { mode: "signedIn" } } });
    await publicPage.goto(`${baseURL}/presentations/${source._id}`);
    assert.match(publicPage.url(), /\/login/);
    await Zine.updateOne({ _id: source._id }, { $set: { deletedAt: new Date() } });
    const deleted = await page.goto(`${baseURL}/presentations/${source._id}`);
    assert.equal(deleted?.status(), 404);
    await page.goto(`${baseURL}/admin/presentations/new`);
    await page.getByLabel("Presentation title", { exact: true }).fill("Browser-created deck");
    await page.getByRole("button", { name: "Rich text", exact: true }).click();
    await page.locator(".deck-object .ql-editor").fill("Native slide text");
    assert.equal(await page.locator(".deck-object .ql-editor").evaluate(element => getComputedStyle(element).fontSize), "32px");
    await page.getByRole("tab", { name: "Effects", exact: true }).click();
    await page.getByLabel("Enable drop shadow", { exact: true }).check();
    await page.getByLabel("Shadow horizontal offset", { exact: true }).fill("0.5");
    await page.getByLabel("Shadow vertical offset", { exact: true }).fill("0.75");
    await page.getByLabel("Shadow blur", { exact: true }).fill("1");
    assert.match(await page.locator(".deck-object").evaluate(element => getComputedStyle(element).filter), /drop-shadow/);
    await page.getByRole("button", { name: "Presentation settings", exact: true }).click();
    await page.getByLabel("Slug", { exact: true }).fill("Custom Presentation URL");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForURL("**/admin/presentations/*/edit");
    const createdId = page.url().split("/").at(-2)!;
    assert.equal((await Zine.findById(createdId).lean<any>()).slug, "custom-presentation-url");
    await page.reload();
    await page.getByRole("button", { name: "Presentation settings", exact: true }).click();
    assert.equal(await page.getByLabel("Slug", { exact: true }).inputValue(), "custom-presentation-url");
    await page.getByLabel("Slug", { exact: true }).fill("Renamed Presentation URL");
    assert.match((await Presentation.findById(createdId).lean<any>()).deck.slides[0].objects[0].html, /Native slide text/);
    assert.deepEqual((await Presentation.findById(createdId).lean<any>()).deck.slides[0].objects[0].shadow,
      { enabled: true, x: 8, y: 12, blur: 16, color: "rgba(0,0,0,0.3)" });
    const downloadPNG = page.waitForEvent("download");
    await page.getByRole("button", { name: "Page PNG", exact: true }).click();
    assert.match((await downloadPNG).suggestedFilename(), /\.png$/);
    const downloadPDF = page.waitForEvent("download");
    await page.getByRole("button", { name: "Presentation PDF", exact: true }).click();
    assert.match((await downloadPDF).suggestedFilename(), /\.pdf$/);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByRole("button", { name: "Unpublish", exact: true }).waitFor();
    assert.equal(await page.getByLabel("Slug", { exact: true }).inputValue(), "renamed-presentation-url");
    const renamed = await publicPage.goto(`${baseURL}/present/renamed-presentation-url`);
    assert.equal(renamed?.status(), 200);
    await publicPage.locator('[data-active="true"]').getByText("Native slide text").waitFor();
    assert.match(await publicPage.locator('[data-active="true"] .deck-text').evaluate(element => getComputedStyle(element.parentElement!).filter), /drop-shadow/);
    await page.getByRole("button", { name: "Unpublish", exact: true }).click();
    await page.getByRole("button", { name: "Publish", exact: true }).waitFor();
    const pdf = new jsPDF(); pdf.text("Imported page", 10, 10);
    pdf.addPage([400, 200], "landscape"); pdf.text("Wide imported page", 10, 10);
    // Force a second-page storage failure only in this disposable database.
    // The already-created first page and both pages' files must be rolled back.
    await MediaAsset.createCollection();
    const uploadFiles = async () => (await Promise.all(["media", "thumbnails"].map(async folder =>
      (await readdir(path.join("public/uploads", folder)).catch(() => [])).map(file => `${folder}/${file}`)
    ))).flat().sort();
    const beforeFiles = await uploadFiles();
    const beforeAssets = await MediaAsset.countDocuments();
    await mongoose.connection.db!.command({ collMod: MediaAsset.collection.name, validator: { title: { $ne: "Forced failure — Page 2" } }, validationAction: "error" });
    try {
      const failed = await context.request.post(`${baseURL}/api/admin/presentations/import`, { multipart: {
        title: "Forced failure", pageSize: "16:9",
        pdf: { name: "failure.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf.output("arraybuffer")) },
      } });
      assert.equal(failed.status(), 500);
      const failure = await failed.json();
      assert.equal(await Presentation.countDocuments({ _id: failure.importId }), 0);
      assert.equal(await Zine.countDocuments({ _id: failure.importId }), 0);
      assert.equal(await MediaAsset.countDocuments(), beforeAssets);
      assert.deepEqual(await uploadFiles(), beforeFiles);
    } finally {
      await mongoose.connection.db!.command({ collMod: MediaAsset.collection.name, validator: {} });
    }
    await page.goto(`${baseURL}/admin/presentations/import`);
    await page.getByLabel("PDF file", { exact: true }).setInputFiles({ name: "browser-import.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf.output("arraybuffer")) });
    await page.getByLabel("Page size", { exact: true }).selectOption("16:9");
    await page.getByRole("button", { name: "Import PDF", exact: true }).click();
    await page.waitForURL("**/admin/presentations/*/edit");
    const importedId = page.url().split("/").at(-2)!;
    const imported = await Presentation.findById(importedId).lean<any>();
    assert.equal(imported.deck.slides.length, 2);
    assert.equal(imported.deck.aspect, "16:9");
    assert.equal(imported.deck.pageUnit, "px");
    assert.equal(imported.deck.slides[0].objects[0].type, "image");
    assert.equal(imported.published, null);
    const imageUrl = imported.deck.slides[0].objects[0].mediaUrl;
    const imageResponse = await context.request.get(new URL(protectedMediaUrl(imageUrl), baseURL).href);
    assert.equal(imageResponse.status(), 200);
    // Build and apply a layout through the same interface used for imported pages.
    await page.getByRole("tab", { name: "Layouts", exact: true }).click();
    await page.getByRole("button", { name: "Shape", exact: true }).click();
    await page.getByRole("tab", { name: "Pages", exact: true }).click();
    const layoutValue = await page.getByLabel("Page layout", { exact: true }).locator("option").nth(1).getAttribute("value");
    await page.getByLabel("Page layout", { exact: true }).selectOption(layoutValue!);
    await page.getByRole("button", { name: "Apply layout", exact: true }).click();
    await page.getByRole("button", { name: "Apply layout", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 2);
    await page.getByRole("button", { name: "Presentation settings", exact: true }).click();
    await page.getByLabel("Page size", { exact: true }).selectOption("16:9-4k");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Presentation saved." }).waitFor();
    const updatedImport = (await Presentation.findById(importedId).lean<any>()).deck;
    assert.equal(updatedImport.slides[0].objects.length, 2);
    assert.equal(updatedImport.slides[0].objects[0].mediaUrl, imageUrl);
    assert.equal(updatedImport.slides[0].objects[1].layoutSourceId, layoutValue);
    assert.equal(updatedImport.slides[0].objects[0].height, 2160);
    await page.reload();
    await page.getByLabel("Page layout", { exact: true }).selectOption(layoutValue!);
    await page.getByRole("button", { name: "Apply layout", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 2);
    const editablePdf = new jsPDF({ unit: "pt", format: [600, 400], orientation: "landscape" });
    editablePdf.setFillColor("#ff0000"); editablePdf.rect(20,20,100,50,"F");
    editablePdf.setFont("helvetica", "bold"); editablePdf.setFontSize(24); editablePdf.setTextColor("#123456"); editablePdf.text("Editable PDF text", 40,150);
    const embeddedImage = createCanvas(30,30);
    embeddedImage.getContext("2d").fillStyle = "#00ff00";
    embeddedImage.getContext("2d").fillRect(0,0,30,30);
    editablePdf.addImage(embeddedImage.toDataURL("image/png"), "PNG", 200,200,30,30);
    editablePdf.addPage(); editablePdf.triangle(10,10,50,10,30,50,null); editablePdf.clip(); editablePdf.discardPath(); editablePdf.text("Fallback", 20,20);
    await page.goto(`${baseURL}/admin/presentations/import`);
    assert.equal(await page.getByLabel("Import mode", { exact: true }).inputValue(), "image");
    await page.getByLabel("Import mode", { exact: true }).selectOption("editable");
    await page.getByLabel("PDF file", { exact: true }).setInputFiles({ name: "editable.pdf", mimeType: "application/pdf", buffer: Buffer.from(editablePdf.output("arraybuffer")) });
    await page.getByRole("button", { name: "Import PDF", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Editable pages: 1. Pages kept as images: 1." }).waitFor();
    await page.getByRole("link", { name: "Open presentation", exact: true }).click();
    await page.waitForURL("**/admin/presentations/*/edit");
    await page.locator(".deck-object").first().waitFor();
    const editableId = page.url().split("/").at(-2)!;
    const editableDeck = (await Presentation.findById(editableId).lean<any>()).deck;
    assert.deepEqual(editableDeck.slides[0].objects.map((o: any) => o.type), ["block", "text", "image"]);
    assert.ok(editableDeck.slides[0].objects[0].vectorPath.d);
    assert.equal(editableDeck.slides[1].objects[0].locked, true);
    assert.match(editableDeck.slides[1].notes, /clip/i);
    assert.equal(await page.locator(".deck-object").first().locator("svg path[fill]").first().getAttribute("fill"), "rgba(255,0,0,1)");
    await page.screenshot({ path: "backups/test-artifacts/pdf-editable-import.png", fullPage: true });
    await page.locator(".deck-object").first().click();
    await page.getByLabel("Shape foreground color", { exact: true }).fill("#0000ff");
    await page.locator(".deck-object").nth(1).dblclick();
    await page.locator(".deck-object .ql-editor").fill("Edited imported text");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Presentation saved." }).waitFor();
    await page.reload();
    await page.locator(".deck-object").first().waitFor();
    const editedImport = (await Presentation.findById(editableId).lean<any>()).deck;
    assert.match(editedImport.slides[0].objects[1].html, /Edited imported text/);
    assert.ok(editedImport.slides[0].objects[0].vectorPath.d);
    assert.equal(await page.locator(".deck-object").first().locator("svg path[fill]").first().getAttribute("fill"), "#0000ff");
    const editableDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "Presentation PDF", exact: true }).click();
    assert.match((await editableDownload).suggestedFilename(), /\.pdf$/);
    // A real browser export uses page clipping and tagged text; the original
    // editable implementation incorrectly flattened this entire page.
    const sourcePage = await context.newPage();
    await sourcePage.setContent('<html><body><h1 style="color:#123456">Real exported presentation</h1><div style="background:#ff0000;width:100px;height:50px"></div><p>Text inside a normal browser PDF export.</p></body></html>');
    const browserPdf = await sourcePage.pdf({ width:"960px",height:"540px",printBackground:true,tagged:true });
    await sourcePage.close();
    await page.goto(`${baseURL}/admin/presentations/import`);
    await page.getByLabel("Import mode",{exact:true}).selectOption("editable");
    await page.getByLabel("PDF file",{exact:true}).setInputFiles({name:"browser-export.pdf",mimeType:"application/pdf",buffer:browserPdf});
    await page.getByRole("button",{name:"Import PDF",exact:true}).click();
    await page.getByRole("status").filter({hasText:"Editable pages: 1. Pages kept as images: 0."}).waitFor();
    await page.getByRole("link",{name:"Open presentation",exact:true}).click();
    await page.waitForURL("**/admin/presentations/*/edit");
    await page.locator(".deck-object").first().waitFor();
    const browserImport = (await Presentation.findById(page.url().split("/").at(-2)!).lean<any>()).deck;
    assert.ok(browserImport.slides[0].objects.some((o:any)=>o.type === "text" && o.html.includes("Real exported presentation")));
    assert.ok(browserImport.slides[0].objects.some((o:any)=>o.vectorPath));
    assert.equal(browserImport.slides[0].objects.some((o:any)=>o.type === "image"),false);
    await page.screenshot({path:"backups/test-artifacts/pdf-browser-export-import.png",fullPage:true});
    for (const type of ["Shape", "Custom shape"]) {
      await page.goto(`${baseURL}/admin/presentations/new`);
      await page.getByRole("button", { name: type, exact: true }).click();
      await page.getByLabel(type === "Shape" ? "Toolbar shape" : "Toolbar custom shape", { exact: true }).selectOption(type === "Shape" ? "ellipse" : "test-triangle");
      assert.equal(await page.getByRole("tab", { name: "Block properties", exact: true }).getAttribute("aria-selected"), "true");
      assert.equal(await page.getByLabel("Object width", { exact: true }).isVisible(), false);
      await page.getByLabel("Shape width", { exact: true }).fill("20");
      await page.getByLabel("Shape height", { exact: true }).fill("10");
      await page.getByRole("button", { name: "Lock shape aspect ratio", exact: true }).click();
      await page.getByLabel("Shape width", { exact: true }).fill("30");
      assert.equal(await page.getByLabel("Shape height", { exact: true }).inputValue(), "15");
      await page.getByRole("tab", { name: "Size and position", exact: true }).click();
      await page.getByLabel("Object height", { exact: true }).fill("20");
      assert.equal(await page.getByLabel("Shape width", { exact: true }).inputValue(), "40");
      const handle = await page.getByRole("button", { name: "Resize object", exact: true }).boundingBox();
      assert.ok(handle);
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(handle.x + 25, handle.y + 35, { steps: 4 });
      await page.mouse.up();
      const width = Number(await page.getByLabel("Shape width", { exact: true }).inputValue());
      const height = Number(await page.getByLabel("Shape height", { exact: true }).inputValue());
      assert.ok(Math.abs(width / height - 2) < 0.001);
      await page.getByLabel("Shape transparency", { exact: true }).fill("40");
      await page.getByRole("tab", { name: "Effects", exact: true }).click();
      await page.getByLabel("Enable drop shadow", { exact: true }).check();
      await page.locator(".deck-object").click({ button: "right" });
      assert.equal(await page.getByRole("menuitem", { name: "Paste styles", exact: true }).isDisabled(), true);
      await page.getByRole("menuitem", { name: "Copy styles", exact: true }).click();
      await page.getByLabel("Enable drop shadow", { exact: true }).uncheck();
      await page.getByLabel("Shape transparency", { exact: true }).fill("0");
      await page.locator(".deck-object").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Paste styles", exact: true }).click();
      assert.equal(await page.getByLabel("Enable drop shadow", { exact: true }).isChecked(), true);
      assert.equal(await page.getByLabel("Shape transparency", { exact: true }).inputValue(), "40");
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await page.locator(".deck-object").click();
      await page.getByRole("tab", { name: "Effects", exact: true }).click();
      assert.equal(await page.getByLabel("Enable drop shadow", { exact: true }).isChecked(), false);
      await page.getByRole("button", { name: "Redo", exact: true }).click();
      await page.locator(".deck-object").click({ button: "right" });
      await page.getByRole("tab", { name: "Block properties", exact: true }).click();
      assert.equal(await page.getByRole("menu").count(), 0);
      await page.getByRole("button", { name: "Lock block", exact: true }).click();
      await page.locator(".deck-object").click({ button: "right" });
      assert.equal(await page.getByRole("menuitem", { name: "Paste styles", exact: true }).isDisabled(), true);
      await page.getByRole("tab", { name: "Block properties", exact: true }).click();
      assert.equal(await page.getByLabel("Shape width", { exact: true }).isDisabled(), true);
      assert.equal(await page.getByRole("button", { name: "Unlock block", exact: true }).locator("svg.lucide-lock-open").count(), 1);
      await page.getByRole("button", { name: "Unlock block", exact: true }).click();
      await page.getByRole("button", { name: "Shape settings", exact: true }).click();
      assert.equal(await page.getByRole("tab", { name: "Block properties", exact: true }).getAttribute("aria-selected"), "true");
      await page.screenshot({ path: `backups/test-artifacts/${type === "Shape" ? "shape" : "custom-shape"}-toolbar.png`, fullPage: true });
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForURL("**/admin/presentations/*/edit");
      const shapeDeck = await Presentation.findById(page.url().split("/").at(-2)!).lean<any>();
      assert.equal(shapeDeck.deck.slides[0].objects[0].aspectLocked, true);
      assert.match(shapeDeck.deck.slides[0].objects[0].block.color, /0\.6\)/);
      if (type === "Shape") {
        await page.locator(".deck-object").click();
        await page.getByLabel("Toolbar shape", { exact: true }).selectOption("rectangle");
        await page.getByLabel("Border size", { exact: true }).fill("1");
        await page.getByLabel("Border rounding", { exact: true }).fill("2");
        const shape = page.locator(".deck-object .pb-shape");
        assert.equal(await shape.locator('path[fill-rule="evenodd"]').count(), 1);
        assert.equal(await shape.evaluate(element => getComputedStyle(element.parentElement!).borderWidth), "0px");
        await shape.screenshot({ path: "backups/test-artifacts/rounded-shape-border.png" });
        // A radius smaller than the outline must still have smooth outer corners.
        await page.getByLabel("Border rounding", { exact: true }).fill("0.5");
        await shape.screenshot({ path: "backups/test-artifacts/rounded-shape-thick-border.png" });
      }
    }
    await page.goto(`${baseURL}/admin/presentations/new`);
    await page.getByRole("button", { name: "Shape", exact: true }).click();
    await page.getByRole("button", { name: "Duplicate block", exact: true }).click();
    await page.locator(".deck-surface.is-editing").click({ button: "right", position: { x: 5, y: 5 } });
    await page.getByRole("menuitem", { name: "Select all blocks", exact: true }).click();
    await page.getByRole("button", { name: "Group", exact: true }).click();
    await page.getByRole("button", { name: "Duplicate group", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 4);
    assert.equal(await page.locator(".deck-object.selected").count(), 2);
    await page.locator(".deck-object.selected").last().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Duplicate group", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 6);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 4);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForURL("**/admin/presentations/*/edit");
    const grouped = (await Presentation.findById(page.url().split("/").at(-2)!).lean<any>()).deck.slides[0].objects;
    assert.equal(grouped[0].groupId, grouped[1].groupId);
    assert.equal(grouped[2].groupId, grouped[3].groupId);
    assert.notEqual(grouped[0].groupId, grouped[2].groupId);
    assert.equal(grouped[2].x, grouped[0].x + 20);
    await page.locator(".deck-object").last().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy blocks", exact: true }).click();
    await page.getByRole("button", { name: "New page", exact: true }).click();
    await page.locator(".deck-surface.is-editing").click({ button: "right", position: { x: 5, y: 5 } });
    await page.getByRole("menuitem", { name: "Paste blocks", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 2);
    assert.equal(await page.locator(".deck-object.selected").count(), 2);
    // Toolbar focus leaves text editing, allowing native clipboard shortcuts.
    await page.getByRole("button", { name: "Copy blocks", exact: true }).focus();
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Control+v");
    await page.waitForFunction(() => document.querySelectorAll(".deck-object").length === 4);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 2);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    assert.equal(await page.locator(".deck-object").count(), 4);
    // An external text paste must not reuse the stored block clipboard.
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", "External clipboard text");
      document.body.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    });
    assert.equal(await page.locator(".deck-object").count(), 5);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Presentation saved." }).waitFor();
    const pastedDeck = (await Presentation.findById(page.url().split("/").at(-2)!).lean<any>()).deck;
    const pasted = pastedDeck.slides[1].objects;
    assert.equal(pasted[0].groupId, pasted[1].groupId);
    assert.notEqual(pasted[0].groupId, grouped[2].groupId);
    assert.notEqual(pasted[0].groupId, pasted[2].groupId);
    assert.equal(pasted[0].x, grouped[2].x);
    assert.equal(pasted[2].x, pasted[0].x + 20);
    assert.match(pasted[4].html, /External clipboard text/);
    assert.deepEqual(errors, []);
    console.log("Browser checks passed: legacy URL, converted editor, draft snapshot, hidden-page navigation, access restrictions, deleted content, native text editing, PNG/PDF export, PDF import, create, publish and unpublish.");
  } catch (error) {
    console.error(logs.slice(-5000));
    throw error;
  } finally {
    await browser?.close();
    child.kill();
    const uploadRoot = path.resolve("public/uploads");
    for (const asset of await MediaAsset.find().lean<any[]>()) {
      for (const url of [asset.url, asset.thumbnailUrl]) {
        if (!url?.startsWith("/uploads/")) continue;
        const file = path.resolve("public", url.slice(1));
        if (file.startsWith(uploadRoot + path.sep)) await unlink(file).catch(() => {});
      }
    }
    if (mongoose.connection.name === database && database.startsWith("aperture_presentation_test_")) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
