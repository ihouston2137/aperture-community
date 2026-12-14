import { chromium } from "@playwright/test";
import { renderPdfSlides } from "../lib/pdf-presentation";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<html><body><h1 style="color:#123456">Real exported presentation</h1><div style="background:#ff0000;width:100px;height:50px"></div><p>Text inside a normal browser PDF export.</p></body></html>');
    const pdf = await page.pdf({ width: '960px', height: '540px', printBackground: true, tagged: true });
    const task = getDocument({ data: new Uint8Array(pdf) });
    const ops = await (await (await task.promise).getPage(1)).getOperatorList();
    ops.fnArray.forEach((op, i) => console.log(Object.entries(OPS).find(([,v]) => v===op)?.[0], JSON.stringify(ops.argsArray[i]).slice(0,350)));
    await task.destroy();
    await renderPdfSlides(new Uint8Array(pdf), async p => console.log(JSON.stringify({ page: p.number, reason: p.editable?.fallbackReason, types: p.editable?.objects.map(e => e.object.type) })), undefined, 2560, 'editable');
  } finally { await browser.close(); }
}
void main();
