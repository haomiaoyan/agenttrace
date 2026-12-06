/**
 * 截图 + 数值探针：起一个静态服（dist，前缀 /agenttrace/），用系统 Chrome 打开，
 * 滚到指定 section，截该 figure 的图，同时把 canvas 的像素统计打出来。
 *
 * 用法：node tools/shot.mjs s3 1440
 * 输出：.tmp/shot-<id>-<w>.png + stdout 一行 JSON
 */
import { createServer } from 'node:http';
import { mkdirSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const ROOT = dirname(fileURLToPath(new URL('.', import.meta.url)));
const DIST = join(ROOT, 'dist');
const TMP = join(ROOT, '.tmp');
const BASE = '/agenttrace/';
const PORT = Number(process.env.SHOT_PORT || 5193);

const CHROME =
  process.env.SITE_CHROME ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
  ].find((p) => existsSync(p));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const id = process.argv[2] || 's3';
const width = Number(process.argv[3] || 1440);
const height = Number(process.argv[4] || 900);
/** SHOT_DPR=2 可以模拟高分屏，用来验证 canvas 后备缓冲是否跟着 dpr 走 */
const dpr = Number(process.env.SHOT_DPR || 1);

if (!CHROME) {
  console.error('no chrome');
  process.exit(1);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    let p = decodeURIComponent(url.pathname);
    if (!p.startsWith(BASE)) return res.writeHead(404).end('outside base');
    p = p.slice(BASE.length) || 'index.html';
    if (p.endsWith('/')) p += 'index.html';
    const buf = await readFile(join(DIST, p));
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404).end('not found');
  }
});

await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

mkdirSync(TMP, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [`--force-device-scale-factor=${dpr}`, "--hide-scrollbars"],
  defaultViewport: { width, height, deviceScaleFactor: dpr },
});

const page = await browser.newPage();
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await page.goto(`http://127.0.0.1:${PORT}${BASE}#${id}`, { waitUntil: 'networkidle0' });
await page.evaluate((sid) => document.getElementById(sid)?.scrollIntoView(), id);
await new Promise((r) => setTimeout(r, 900));

const fig = await page.$(`#${id} figure.stage`);
if (!fig) {
  console.error('no figure in', id);
  await browser.close();
  server.close();
  process.exit(1);
}
const file = join(TMP, `shot-${id}-${width}.png`);
await fig.screenshot({ path: file });

const stats = await page.evaluate((sid) => {
  const c = document.querySelector(`#${sid} figure.stage canvas`);
  if (!c) return null;
  const ctx = c.getContext('2d');
  const { width: bw, height: bh } = c;
  const data = ctx.getImageData(0, 0, bw, bh).data;
  const colTop = new Array(bw).fill(-1);
  const colBot = new Array(bw).fill(-1);
  const colCount = new Array(bw).fill(0);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const a = data[(y * bw + x) * 4 + 3];
      if (a > 24) {
        colCount[x]++;
        if (colTop[x] < 0) colTop[x] = y;
        colBot[x] = y;
      }
    }
  }
  // 竖线：某一列几乎整列有像素（高度 > 画布 60%）
  const lines = [];
  for (let x = 0; x < bw; x++) {
    if (colBot[x] - colTop[x] > bh * 0.6) lines.push({ x, top: colTop[x], bot: colBot[x], n: colCount[x] });
  }
  // 条形行带：只取「横向很宽」的行（条形填充），给出最上/最下一行的 y
  const rowLit = [];
  for (let y = 0; y < bh; y++) {
    let n = 0;
    for (let x = 0; x < bw; x++) if (data[(y * bw + x) * 4 + 3] > 24) n++;
    if (n > bw * 0.2) rowLit.push(y);
  }
  const rect = c.getBoundingClientRect();
  return {
    canvas: { w: bw, h: bh, cssW: Math.round(rect.width), cssH: Math.round(rect.height) },
    lines,
    barTop: rowLit[0] ?? -1,
    barBot: rowLit[rowLit.length - 1] ?? -1,
  };
}, id);

console.log(JSON.stringify({ file, stats }));
await browser.close();
server.close();
