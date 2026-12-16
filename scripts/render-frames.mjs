// Headless renders of a preset shot: node scripts/render-frames.mjs <url> <outDir> <shot#> <from> <to> <fps> [width]
// Needs Playwright (npm i -D playwright). The in-page "Export MP4" button is the normal way to render.
import pw from 'playwright';
const { chromium } = pw;
import { mkdirSync } from 'node:fs';
const [url, out, shotNo = '1', from = '0', to = '1', fps = '30', width = '1280'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const w = Number(width),
  h = Math.round((w * 9) / 16);
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: w, height: h } });
page.on('console', (m) => console.log('[page]', m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`${url}?ui=0&w=${w}&off=${process.env.OFF ?? ''}`);
await page.waitForFunction(() => window.teaserReady === true, null, {
  timeout: 120000,
});
// Pass a comma list as <from> (e.g. 3,10,18) to render just those times.
const times = from.includes(',') ? from.split(',').map(Number) : [];
if (!times.length) for (let t = Number(from); t <= Number(to) + 1e-6; t += 1 / Number(fps)) times.push(t);
let i = 0;
for (const t of times) {
  await page.evaluate(([n, t]) => window.teaser.renderAt(n, t), [Number(shotNo) - 1, t]);
  await page.locator('canvas').screenshot({ path: `${out}/f${String(i++).padStart(5, '0')}.png` });
  if (i % 10 === 0) console.log(`frame ${i}/${times.length}`);
}
await browser.close();
