/**
 * Regenerate the guide images locally: CHROME_PATH=/path/to/chromium
 * node scripts/render-guide-workflows.mjs. Requires ImageMagick convert.
 * The raster files, not this template, are shipped with the website.
 */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const allRows = JSON.parse(await fs.readFile(new URL('guide-workflow-art.json', import.meta.url), 'utf8'));
const slugs = process.argv.slice(2);
const data = slugs.length ? allRows.filter(row => slugs.includes(row.article)) : allRows;
for (const slug of slugs) {
  if (!data.some(row => row.article === slug)) throw new Error(`Unknown guide slug: ${slug}`);
}
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mcptest-workflows-'));
const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const css = `
* { box-sizing: border-box; }
body { margin: 0; color: #141f2b; background: #f5f8f6; font-family: Arial, sans-serif; }
article { height: 100vh; display: flex; flex-direction: column; padding: 52px 72px 47px; border-top: 12px solid #14675b; }
header { display: flex; flex-direction: column; gap: 16px; }
.eyebrow { font-size: 24px; font-weight: 700; color: #196459; letter-spacing: .12em; text-transform: uppercase; }
h1 { margin: 0; font-size: 59px; letter-spacing: -.05em; line-height: 1.02; }
main { flex: 1 1 0; min-height: 0; display: flex; align-items: center; padding: 34px 0; }
.layout { width: 100%; }
footer { border-top: 2px solid #c5d6cd; color: #314c49; padding-top: 24px; font-size: 30px; font-weight: 600; line-height: 1.2; }
.compare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 34px; }
.panel { background: white; border: 2px solid #d5e0da; border-radius: 20px; padding: 32px; }
.panel:nth-child(even) { background: #e6f3eb; border-color: #b7d4ca; }
.tag { display: block; color: #12675b; font-family: monospace; font-weight: 700; font-size: 25px; letter-spacing: .035em; }
strong { display: block; font-size: 37px; letter-spacing: -.035em; line-height: 1.06; }
.panel strong { margin: 16px 0 12px; }
p { margin: 0; color: #354754; font-size: 26px; line-height: 1.22; }
.route { display: flex; align-items: stretch; gap: 22px; }
.route .panel { flex: 1 1 0; border-top: 5px solid #196459; min-width: 0; }
.route p { font-family: monospace; font-size: 23px; }
.arrow { color: #196459; align-self: center; font-size: 43px; font-weight: 700; }
.check .row { display: grid; grid-template-columns: 140px 1fr; gap: 23px; align-items: center; min-height: 106px; border-top: 2px solid #c5d6cd; padding: 14px 0; }
.check .row:last-child { border-bottom: 2px solid #c5d6cd; }
.check .tag { background: #dceddf; border-radius: 9px; padding: 13px 10px; text-align: center; }
.check p { margin-top: 7px; }
.timeline .line { display: grid; grid-template-columns: 185px minmax(0, 1fr); align-items: center; min-height: 121px; }
.timeline .line + .line { border-top: 2px solid #d5e0da; }
.track { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 20px; }
.track::before { content: ''; position: absolute; top: 50%; left: 0; right: 0; border-top: 5px solid #7d9e91; }
.track span { z-index: 1; background: #fff; padding: 12px 17px; border: 2px solid #c5d6cd; border-radius: 8px; font-size: 26px; font-weight: 700; }
.track span:last-child, .timeline .line:last-child .track span:nth-child(2) { background: #dceddf; border-color: #b5d3c6; }
@media (max-width: 700px) {
  article { padding: 35px 38px 31px; border-top-width: 9px; }
  header { gap: 11px; }
  .eyebrow { font-size: 20px; }
  h1 { font-size: 47px; }
  main { padding: 26px 0; }
  footer { padding-top: 20px; font-size: 29px; }
  .compare { grid-template-columns: 1fr; gap: 18px; }
  .panel { padding: 24px; border-radius: 13px; }
  .tag { font-size: 25px; }
  strong { font-size: 34px; }
  .panel strong { margin: 10px 0 9px; }
  p { font-size: 28px; }
  .route { flex-direction: column; gap: 11px; }
  .route .panel { display: grid; grid-template-columns: 70px 1fr; align-items: center; column-gap: 13px; border-top-width: 2px; padding: 18px 22px; }
  .route .panel strong { margin: 0; }
  .route .panel p { grid-column: 2; margin-top: 5px; font-size: 25px; }
  .route .arrow { transform: rotate(90deg); height: 28px; line-height: 26px; font-size: 32px; }
  .check .row { grid-template-columns: 112px 1fr; gap: 20px; min-height: 128px; }
  .check .tag { font-size: 21px; }
  .check p { font-size: 27px; }
  .timeline .line { display: block; padding: 21px 0; }
  .timeline .track { margin-top: 24px; gap: 12px; }
  .timeline .track span { font-size: 24px; padding: 12px; }
}
`;
const panel = ([tag, title, body]) => `<div class="panel"><span class="tag">${esc(tag)}</span><strong>${esc(title)}</strong><p>${esc(body)}</p></div>`;
const render = row => {
  const title = { compare: 'Compare', timeline: 'Response timing', route: 'Request path', check: 'Decision guide' }[row.style];
  const body = row.style === 'timeline'
    ? row.items.map(([label, ...stops]) => `<div class="line"><span class="tag">${esc(label)}</span><div class="track">${stops.map(stop => `<span>${esc(stop)}</span>`).join('')}</div></div>`).join('')
    : row.style === 'check'
      ? row.items.map(([tag, headline, description]) => `<div class="row"><span class="tag">${esc(tag)}</span><div><strong>${esc(headline)}</strong><p>${esc(description)}</p></div></div>`).join('')
      : row.items.map(panel).join(row.style === 'route' ? '<span class="arrow">→</span>' : '');
  return `<!doctype html><meta charset="utf-8"><style>${css}</style><article><header><span class="eyebrow">${title}</span><h1>${esc(row.title)}</h1></header><main><div class="layout ${row.style}">${body}</div></main><footer>${esc(row.note)}</footer></article>`;
};

const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
try {
  for (const [width, height, suffix] of [[1200, 700, ''], [640, 780, '-compact']]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    for (const row of data) {
      await page.setContent(render(row));
      const layout = await page.evaluate(() => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const content = bounds('.layout');
        const main = bounds('main');
        return { top: content.top - main.top, bottom: main.bottom - content.bottom, width: document.documentElement.scrollWidth };
      });
      if (Math.min(layout.top, layout.bottom) < 0 || layout.width > width) {
        throw new Error(`${row.name}${suffix} does not fit: ${JSON.stringify(layout)}`);
      }
      const directory = new URL(`../public/article-images/${row.article}/`, import.meta.url);
      await fs.mkdir(directory, { recursive: true });
      const png = path.join(temp, 'frame.png');
      await page.screenshot({path: png});
      const target = new URL(`${row.name}${suffix}.webp`, directory);
      execFileSync('convert', [png, '-strip', '-alpha', 'off', '-quality', '87', '-define', 'webp:method=6', target.pathname]);
      console.log(`${row.name}${suffix}: ${(await fs.stat(target)).size} bytes`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await fs.rm(temp, { recursive: true, force: true });
}
