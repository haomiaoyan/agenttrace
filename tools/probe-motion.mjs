/**
 * Phase 2 实测探针（不是 Phase 4 的 acceptance.mjs）。
 *
 * 只回答任务书里的三个数值问题，每个都用能区分「真动」与「读数假象」的量法：
 *   1. 帧率：页面自己的 rAF 间隔中位数、采样数、超 20 ms 占比
 *      （注入的探针用 __rawRaf，不把自己的调度算进采样）
 *   2. reduced-motion：循环式 rAF 次数、一次性 rAF 次数、canvas 绘制调用次数、
 *      canvas 的 PNG dataURL 是否逐字节不变
 *      判据：帧回调里再调 rAF = 循环；从事件处理器里调 = 一次性合并
 *   3. 横向溢出：375/768/1280/1440 × 深/浅 × 中/英，document.fonts.ready 之后量
 *
 * 用法：npm run build && node tools/probe-motion.mjs
 * 输出：stdout + .tmp/probe-motion.json
 */
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const ROOT = dirname(fileURLToPath(new URL('.', import.meta.url)));
const DIST = join(ROOT, 'dist');
/** 构建用 base: '/agenttrace/'，本地按同一前缀伺服，路径与线上一致 */
const BASE = '/agenttrace/';
const PORT = 5190;

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => existsSync(p));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    let p = decodeURIComponent(url.pathname);
    if (!p.startsWith(BASE)) return res.writeHead(404).end('outside base');
    p = p.slice(BASE.length) || 'index.html';
    if (p.endsWith('/')) p += 'index.html';
    const f = join(DIST, p);
    if (!existsSync(f)) return res.writeHead(404).end('missing');
    res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' });
    res.end(await readFile(f));
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
});

/**
 * 注入到页面里：
 * - __rawRaf：未被包装的原生 rAF，探针自己用它，避免污染采样
 * - 包装后的 rAF：分「帧内重排」（循环）与「帧外发起」（一次性）计数
 * - 绘制调用计数：clearRect / fill / stroke / fillText / width-height 赋值
 */
function installInstrumentation() {
  const w = window;
  const raw = w.requestAnimationFrame.bind(w);
  w.__rawRaf = raw;

  const st = { inFrame: false, loop: 0, oneShot: 0, paint: { clears: 0, fills: 0, strokes: 0, texts: 0, sizeWrites: 0 } };
  w.__st = st;

  Error.stackTraceLimit = 30;
  w.requestAnimationFrame = (cb) => {
    if (st.inFrame) st.loop++;
    else st.oneShot++;
    return raw((now) => {
      st.inFrame = true;
      try {
        cb(now);
      } finally {
        st.inFrame = false;
      }
    });
  };

  const proto = CanvasRenderingContext2D.prototype;
  for (const [name, key] of [
    ['clearRect', 'clears'],
    ['fill', 'fills'],
    ['stroke', 'strokes'],
    ['fillText', 'texts'],
  ]) {
    const orig = proto[name];
    proto[name] = function (...a) {
      st.paint[key]++;
      return orig.apply(this, a);
    };
  }
  for (const prop of ['width', 'height']) {
    const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, prop);
    Object.defineProperty(HTMLCanvasElement.prototype, prop, {
      get() {
        return d.get.call(this);
      },
      set(v) {
        st.paint.sizeWrites++;
        d.set.call(this, v);
      },
      configurable: true,
    });
  }

  w.__reset = () => {
    st.loop = 0;
    st.oneShot = 0;
    st.paint.clears = 0;
    st.paint.fills = 0;
    st.paint.strokes = 0;
    st.paint.texts = 0;
    st.paint.sizeWrites = 0;
  };

  /** canvas 的 PNG 指纹：读的是已绘制像素，本身不触发重绘 */
  w.__snap = () =>
    Array.from(document.querySelectorAll('canvas')).map((c) => {
      const u = c.toDataURL('image/png');
      return { id: c.id, len: u.length, tail: u.slice(-64) };
    });
}

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function pct(a, pred) {
  return a.length ? (a.filter(pred).length / a.length) * 100 : NaN;
}

async function main() {
  if (!CHROME) throw new Error('no chrome/edge');
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const url = `http://127.0.0.1:${PORT}${BASE}`;
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--hide-scrollbars'],
  });
  const out = { url, chrome: CHROME, generatedAt: new Date().toISOString() };

  try {
    // ────────── 1. 帧率（motion 模式）──────────
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
      await page.evaluateOnNewDocument(installInstrumentation);
      await page.goto(url, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);

      // 弃前 1 s：这一秒正好是首屏入场 + 五块 canvas 的揭示动画，最忙
      await new Promise((r) => setTimeout(r, 1000));

      const sample = await page.evaluate(async () => {
        const raf = window.__rawRaf;
        const frames = [];
        let last = 0;
        const t0 = performance.now();
        await new Promise((resolve) => {
          const tick = (now) => {
            if (last) frames.push(now - last);
            last = now;
            // 匀速下滚：让在视口里的 canvas 持续重绘，这才是要测的负载
            window.scrollBy(0, 1.4);
            if (now - t0 < 2600) raf(tick);
            else resolve();
          };
          raf(tick);
        });
        return { frames, elapsed: performance.now() - t0, scrolled: window.scrollY };
      });

      const iv = sample.frames.slice(1);
      const sorted = [...iv].sort((a, b) => a - b);
      out.frame = {
        samples: iv.length,
        sampledOverMs: Math.round(sample.elapsed),
        warmupDiscardedMs: 1000,
        medianMs: +median(iv).toFixed(2),
        p95Ms: +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2),
        maxMs: +Math.max(...iv).toFixed(2),
        over20msPct: +pct(iv, (v) => v > 20).toFixed(2),
        over25msPct: +pct(iv, (v) => v > 25).toFixed(2),
        canvases: await page.evaluate(() => document.querySelectorAll('canvas').length),
      };
      await page.close();
    }

    // ────────── 2. reduced-motion ──────────
    {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
      await page.evaluateOnNewDocument(installInstrumentation);
      await page.goto(url, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      // 等页面彻底稳定（字体、布局、canvas 首绘都结束）
      await new Promise((r) => setTimeout(r, 2500));

      await page.evaluate(() => window.__reset());
      const before = await page.evaluate(() => window.__snap());
      await new Promise((r) => setTimeout(r, 1500));
      const idle = await page.evaluate(() => ({
        loop: window.__st.loop,
        oneShot: window.__st.oneShot,
        paint: { ...window.__st.paint },
      }));
      const afterIdle = await page.evaluate(() => window.__snap());

      // 滚一遍全页再滚回来：reduce 下「本来会动」的机会全给到
      await page.evaluate(() => window.__reset());
      await page.evaluate(async () => {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        for (let y = 0; y <= max; y += 180) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 12));
        }
        window.scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 450));
      });
      const scroll = await page.evaluate(() => ({
        loop: window.__st.loop,
        oneShot: window.__st.oneShot,
        paint: { ...window.__st.paint },
      }));
      const afterScroll = await page.evaluate(() => window.__snap());

      const same = (a, b) => a.every((x, i) => x.len === b[i].len && x.tail === b[i].tail);

      out.reducedMotion = {
        mediaReduce: await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
        mediaMotionOk: await page.evaluate(() => matchMedia('(prefers-reduced-motion: no-preference)').matches),
        idle1500ms: idle,
        scrolledWholePage: scroll,
        canvases: before.length,
        canvasStaticAfter1500ms: same(before, afterIdle),
        canvasStaticAfterScroll: same(before, afterScroll),
        canvasIds: before.map((c) => c.id),
      };
      await page.close();
    }

    // ────────── 3. 横向溢出 ──────────
    {
      const rows = [];
      for (const width of [375, 768, 1280, 1440]) {
        for (const theme of ['dark', 'light']) {
          for (const lang of ['zh', 'en']) {
            const page = await browser.newPage();
            await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
            // 主题与语言直接写进 localStorage：首帧即为目标状态，不用等切换
            await page.evaluateOnNewDocument(
              (th, lg) => {
                try {
                  localStorage.setItem('agenttrace:theme', th);
                  localStorage.setItem('agenttrace:lang', lg);
                } catch {
                  /* ignore */
                }
              },
              theme,
              lang,
            );
            await page.goto(url, { waitUntil: 'load' });
            await page.evaluate(() => document.fonts.ready);
            await new Promise((r) => setTimeout(r, 400));

            const res = await page.evaluate(() => {
              const de = document.documentElement;
              // 断言选择器真的命中了目标状态，否则「0 溢出」可能测的是默认主题
              const applied = { theme: de.dataset.theme, lang: de.lang };
              const offenders = [];
              for (const el of document.querySelectorAll('body *')) {
                const r = el.getBoundingClientRect();
                if (r.width > 0 && r.right > de.clientWidth + 1) {
                  if (offenders.length < 5)
                    offenders.push(
                      el.tagName.toLowerCase() +
                        (el.id ? '#' + el.id : '') +
                        ` right=${Math.round(r.right)} w=${Math.round(r.width)}`,
                    );
                }
              }
              return {
                overflow: de.scrollWidth - de.clientWidth,
                scrollWidth: de.scrollWidth,
                clientWidth: de.clientWidth,
                ...applied,
                offenders,
              };
            });

            rows.push({ width, theme, lang, ...res });

            // 语言依赖的页面必须证实选择器命中，否则数字不可信
            const langOk = lang === 'zh' ? res.lang === 'zh-CN' : res.lang === 'en';
            if (!langOk) rows[rows.length - 1].langMismatch = true;
            if (res.theme !== theme) rows[rows.length - 1].themeMismatch = true;

            await page.close();
          }
        }
      }
      out.overflow = rows;
    }
  } finally {
    await browser.close();
    server.close();
  }

  mkdirSync(join(ROOT, '.tmp'), { recursive: true });
  writeFileSync(join(ROOT, '.tmp/probe-motion.json'), JSON.stringify(out, null, 2));

  console.log('=== FRAME (motion) ===');
  console.log(JSON.stringify(out.frame, null, 2));
  console.log('=== REDUCED-MOTION ===');
  console.log(JSON.stringify(out.reducedMotion, null, 2));
  console.log('=== OVERFLOW ===');
  for (const r of out.overflow) {
    console.log(
      `${String(r.width).padStart(4)} ${r.theme.padEnd(5)} ${String(r.lang).padEnd(6)} ` +
        `scrollW=${r.scrollWidth} clientW=${r.clientWidth} overflow=${r.overflow} ` +
        `[theme=${r.theme} lang=${r.lang}]` +
        (r.offenders.length ? ` offenders=${JSON.stringify(r.offenders)}` : ''),
    );
  }
  const bad = out.overflow.filter((r) => r.overflow !== 0 || r.langMismatch || r.themeMismatch);
  console.log(`\noverflow/mismatch failures: ${bad.length}/${out.overflow.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
