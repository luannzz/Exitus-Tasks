import { chromium } from 'playwright';
const [,, src, out] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage();
await p.goto('file://' + src, { waitUntil: 'networkidle' });
await p.evaluate(() => document.fonts.ready);
await p.pdf({ path: out, format: 'A4', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true,
  headerTemplate: '<div></div>',
  footerTemplate: '<div style="width:100%;font-size:8px;color:#94A3B8;padding:0 15mm;display:flex;justify-content:space-between;font-family:sans-serif"><span>Manual de uso do Prisma</span><span class="pageNumber"></span></div>' });
await b.close();
