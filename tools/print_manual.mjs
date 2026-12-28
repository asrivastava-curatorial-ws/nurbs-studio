// Prints the manual to PDF with Playwright's Chromium: node tools/print_manual.mjs manual.html manual.pdf 1.0.0
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const [from, to, version = ''] = process.argv.slice(2);
if (!from || !to) throw new Error('Say which page to print, and where the PDF goes.');
// The Chrome of this computer, as for the browser tests; PW_BUNDLED=1 takes Playwright's own.
const browser = await chromium.launch(process.env.PW_BUNDLED ? {} : { channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.goto(`${pathToFileURL(from).href}?theme=light`);
  // Pictures are fetched when they come into view; on paper all of them do.
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = 'eager';
    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
    await document.fonts.ready;
    dispatchEvent(new Event('beforeprint'));
  });
  const small = 'font: 8px "Liberation Sans", Arial, sans-serif; color: #59636e; width: 100%; padding: 0 18mm;';
  await page.pdf({
    path: to,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: false,
    margin: { top: '20mm', bottom: '20mm', left: '18mm', right: '18mm' },
    displayHeaderFooter: true,
    headerTemplate: '<span></span>',
    footerTemplate: `<div style='${small} display: flex; justify-content: space-between;'><span>NURBS Studio ${version}</span><span class="pageNumber"></span></div>`,
    outline: true,
    tagged: true,
  });
} finally {
  await browser.close();
}
