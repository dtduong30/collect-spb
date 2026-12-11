// Render art-pulse icons, iOS splash screens and OG image from public/icons/icon.svg.
// Usage (from context-art-pulse): CHROME=<chrome binary> node scripts/gen-icons.mjs "$PWD"
import { chromium } from 'playwright-core'; // not a dependency: npm i --no-save playwright-core
import { readFileSync } from 'node:fs';
const dir = process.argv[2], out = dir + '/public/icons/';
const svg = readFileSync(out + 'icon.svg', 'utf8');
const art = svg.match(/<g[\s\S]*<\/g>/)[0];               // the A, without the rounded tile
const font = (w) => readFileSync(`${dir}/public/fonts/BeVietnamPro-${w}.ttf`).toString('base64');
const AMBER = '#ffa424', INK = '#14181c';
const tile = (scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" style="display:block;width:100%;height:100%">
  <rect width="512" height="512" fill="${AMBER}"/><g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${art}</g></svg>`;
const b = await chromium.launch({ executablePath: process.env.CHROME });
async function png(name, w, h, html) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.setContent(`<style>@font-face{font-family:B;font-weight:700;src:url(data:font/ttf;base64,${font('Bold')})}@font-face{font-family:B;font-weight:500;src:url(data:font/ttf;base64,${font('Medium')})}
    html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}</style>${html}`, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: out + name }); await p.close();
}
await png('icon-192.png', 192, 192, tile());
await png('icon-512.png', 512, 512, tile());
await png('icon-maskable-512.png', 512, 512, tile(0.8));  // A stays inside the 80% safe circle
await png('apple-touch-icon.png', 180, 180, tile());
await png('favicon-32.png', 32, 32, svg.replace('<svg ', '<svg style="display:block;width:100%;height:100%" '));
// iOS launch screens: portrait CSS size x DPR per iPhone class. Amber full screen, A centered.
for (const [w, h, r] of [[440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2], [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2]])
  await png(`splash-${w * r}x${h * r}.png`, w * r, h * r,
    `<div style="width:100%;height:100%;background:${AMBER};display:grid;place-items:center"><div style="width:${Math.round(w * r * 0.42)}px;height:${Math.round(w * r * 0.42)}px">${tile()}</div></div>`);
await png('og.png', 1200, 630, `<div style="width:1200px;height:630px;background:${INK};display:flex;align-items:center;gap:56px;padding-left:110px;box-sizing:border-box">
  <div style="width:300px;height:300px;border-radius:66px;overflow:hidden">${tile()}</div>
  <div style="font-family:B"><div style="font-weight:700;font-size:104px;color:#d8e0e8;line-height:1.1">art-pulse</div>
  <div style="font-weight:500;font-size:40px;color:#8899aa;margin-top:14px">Sẽ xem · Đã xem · Tìm lại</div>
  <div style="width:120px;height:10px;border-radius:5px;background:${AMBER};margin-top:30px"></div></div></div>`);
await b.close();
