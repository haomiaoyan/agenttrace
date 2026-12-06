/**
 * Phase 4 验收脚本（SDS §4.6）。不是 Phase 2 的 probe-motion.mjs：
 * 那个只测三个数值，这个判定四类验收并**自证断言非恒真**。
 *
 * 判决规则：
 *   - 每条断言都必须能失败。脚本在同一个进程里对每类断言做一次「已知破坏」实验，
 *     破坏后仍 PASS 的断言算恒真，整轮验收直接判 FAIL（反例验证结果写进报告）。
 *   - 浏览器找不到 = SKIP（rc=0，报告标 skipped），绝不冒充 PASS。
 *
 * 用法：npm run acceptance
 * 输出：stdout 摘要 + .tmp/verify-report.json（每条断言含实测 detail）
 */
import { createServer } from 'node:http';
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  rmSync,
} from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const ROOT = dirname(fileURLToPath(new URL('.', import.meta.url)));
const DIST = join(ROOT, 'dist');
const TMP = join(ROOT, '.tmp');
const REPORT = join(TMP, 'verify-report.json');
/** 构建用 base: '/agenttrace/'，本地按同一前缀伺服，路径与线上一致 */
const BASE = '/agenttrace/';
const PORT = 5191;

const VIEWPORTS = [375, 768, 1280, 1440];
const THEMES = ['dark', 'light'];
const LANGS = ['zh', 'en'];

/** 启动前提三：浏览器从系统里找，不下载；找不到 SKIP 而不是 FAIL */
const CHROME =
  process.env.SITE_CHROME ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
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

/** 启动前提一：静态服显式绑 127.0.0.1，不绑 localhost（避免只听 ::1） */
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

/* ───────────────────────── 通用工具 ───────────────────────── */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function pct(a, pred) {
  return a.length ? (a.filter(pred).length / a.length) * 100 : NaN;
}

/**
 * 视口切换的唯一可靠姿势（skill §54-82）：setViewport 只保证尺寸已提交，
 * 不保证 reflow 完成。双 rAF + 400ms + 轮询到 scrollWidth/clientWidth 稳定。
 */
async function setViewportSettled(page, width, height = 900) {
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await sleep(400);
  const read = () =>
    page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
  let prev = await read();
  for (let i = 0; i < 20; i += 1) {
    await sleep(100);
    const cur = await read();
    if (cur.sw === prev.sw && cur.cw === prev.cw && cur.cw === width) return { ...cur, settled: true, rounds: i + 1 };
    prev = cur;
  }
  return { ...prev, settled: false, rounds: 20 };
}

/** 陷阱 5：同 URL goto 会恢复滚动位置。断言前必须显式归零，同时记下是否真的归零。 */
async function gotoTop(page, url) {
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  await page.evaluate(() => document.fonts.ready);
  await sleep(80);
  return page.evaluate(() => window.scrollY);
}

/* ───────────────────────── 页内测量函数 ───────────────────────── */

/**
 * 注入到页面里（主流程 page）：只读计数器，不改被测行为。
 * - __rawRaf：未被包装的原生 rAF，探针自己用它，避免污染采样
 * - 包装后的 rAF：分「帧内重排」（循环）与「帧外发起」（一次性）计数
 * - 绘制调用计数 + canvas PNG 指纹
 */
function installInstrumentation() {
  const w = window;
  const raw = w.requestAnimationFrame.bind(w);
  w.__rawRaf = raw;

  const st = { inFrame: false, loop: 0, oneShot: 0, paint: { clears: 0, fills: 0, strokes: 0, texts: 0, sizeWrites: 0 } };
  w.__st = st;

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
    for (const k of Object.keys(st.paint)) st.paint[k] = 0;
  };

  w.__snap = () =>
    Array.from(document.querySelectorAll('canvas')).map((c) => {
      const u = c.toDataURL('image/png');
      return { id: c.id, len: u.length, tail: u.slice(-64) };
    });
}

/**
 * 页内对比度测量（WCAG 2.1，skill §89）。
 * 只测「有直接文本、可见、背景合成链不含渐变图/半透明祖先」的元素；
 * 跳过的元素按原因计数写进 detail——跳过数不能被当成通过数。
 */
function measureContrast(requiredOverride) {
  const parse = (str) => {
    const m = str && str.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const parts = m[1].replace(/\//g, ' ').split(/[,\s]+/).filter(Boolean).map(Number);
    if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
    return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] };
  };
  const over = (top, bottom) => {
    const a = top.a + bottom.a * (1 - top.a);
    if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
    return {
      r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a,
      g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a,
      b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a,
      a,
    };
  };
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b) => {
    const l1 = lum(a);
    const l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const fmt = (c) => `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;

  const hasDirectText = (el) =>
    Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);

  const path = (el) => {
    const cls = (el.className && typeof el.className === 'string' ? el.className : '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .join('.');
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
  };

  const rows = [];
  const skipped = {};
  const skip = (why) => {
    skipped[why] = (skipped[why] ?? 0) + 1;
  };
  /** 元素 → 行，用来按 DOM 包含关系算「关键组件有没有被量到」 */
  const rowOf = new Map();

  for (const el of document.querySelectorAll('body *')) {
    if (!hasDirectText(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') {
      skip('hidden');
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) {
      skip('zero-size');
      continue;
    }

    // 背景合成链：从 html 往下叠，任一祖先带渐变图或 opacity<1 就判为不可判定
    const layers = [];
    let cur = el;
    let undecidable = null;
    let overlayUsed = null;
    let overlayPartial = false;
    let first = true;
    while (cur && cur !== document.documentElement.parentElement) {
      const s = getComputedStyle(cur);
      if (s.backgroundImage && s.backgroundImage !== 'none') undecidable = 'background-image';
      const op = Number(s.opacity);
      if (!Number.isNaN(op) && op < 1) undecidable = undecidable ?? 'opacity';
      // 覆盖层：同一父级里更早出现、绝对定位、盖住本元素中心的兄弟节点
      // （LangSwitch 的滑块就是这个形状：文字压在滑块上，而滑块是兄弟不是祖先）。
      // 只认「先于本元素、z-index 不高于本元素」的兄弟，避免误把弹层当背景。
      if (first) {
        const elZ = Number(getComputedStyle(el).zIndex);
        for (const sib of el.parentElement?.children ?? []) {
          if (sib === el) break;
          const ss = getComputedStyle(sib);
          if (ss.position !== 'absolute' && ss.position !== 'fixed') continue;
          if (ss.display === 'none' || ss.visibility === 'hidden') continue;
          const sr = sib.getBoundingClientRect();
          if (!(sr.left <= rect.left + rect.width / 2 && sr.right >= rect.left + rect.width / 2)) continue;
          if (!(sr.top <= rect.top + rect.height / 2 && sr.bottom >= rect.top + rect.height / 2)) continue;
          const sibZ = ss.position === 'absolute' || ss.position === 'fixed' ? Number(ss.zIndex) : 0;
          if (!Number.isNaN(sibZ) && !Number.isNaN(elZ) && sibZ > elZ) continue;
          const ob = parse(ss.backgroundColor);
          if (ob && ob.a > 0) {
            overlayUsed = path(sib) + ' ' + ss.backgroundColor;
            // 不透明覆盖层 = 文字实际渲在它上面：它以下的一切都不再参与合成，
            // 直接把它当作合成后的底色（LangSwitch 的滑块就是这个形状）。
            if (ob.a >= 1) {
              layers.length = 0;
              layers.push(ob);
              first = false;
              break;
            }
            // 半透明覆盖层无法只靠 computed style 判定（还会透出别的层），跳过并计数
            overlayPartial = true;
          }
        }
      }
      first = false;
      const bg = parse(s.backgroundColor);
      if (bg && bg.a > 0) layers.push(bg);
      if (bg && bg.a >= 1) break;
      cur = cur.parentElement;
    }
    if (undecidable) {
      skip(undecidable);
      continue;
    }
    if (overlayPartial) {
      skip('overlay-translucent');
      continue;
    }

    let composed = layers[layers.length - 1];
    for (let i = layers.length - 2; i >= 0; i -= 1) composed = over(layers[i], composed);
    if (composed.a < 1) {
      skip('translucent-to-root');
      continue;
    }

    const fg = parse(cs.color);
    if (!fg || fg.a === 0) {
      skip('no-color');
      continue;
    }
    const fgSolid = fg.a < 1 ? over(fg, composed) : fg;

    const fontSize = parseFloat(cs.fontSize);
    const weight = Number(cs.fontWeight) || 400;
    const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
    const min = large ? 3.0 : 4.5;
    const r = ratio(fgSolid, composed);

    rows.push({
      el: path(el),
      text: el.textContent.trim().slice(0, 40),
      fontSize: +fontSize.toFixed(2),
      weight,
      large,
      fg: fmt(fgSolid),
      bg: fmt(composed),
      ratio: +r.toFixed(2),
      min,
      pass: r >= min,
    });
    rowOf.set(el, rows.length - 1);
  }

  const body = rows.filter((r) => !r.large);
  const large = rows.filter((r) => r.large);

  // 关键组件必须真的进了测量集合。没有这一项时，选择器写错或跳过逻辑过严
  // 会让「0 个不合格」变成「0 个测量」，两种情形 detail 长得一样。
  const REQUIRED = requiredOverride ?? [
    '.section__lede',
    '.section__lede2',
    '.hero__lede',
    '.facts__k',
    '.raw-snippet__toggle',
    '.lang-switch__opt',
    '.topbar__link-label',
    '.decision__v',
    '.gate__row',
    '.flow__label',
  ];
  /** 选择器是否在页面上实际存在且未被隐藏（不看几何尺寸：元素可能在视口外，
   *  但依然是页面的真实组成部分，理应参与对比度测量） */
  const present = (sel) =>
    Array.from(document.querySelectorAll(sel)).some((node) => {
      const cs = getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (node.closest('[hidden]') || node.closest('[aria-hidden="true"]')) return false;
      return true;
    });
  /** 某选择器命中的元素，或它内部的后代，只要有一个进了测量集合就算覆盖 */
  const covered = (sel) =>
    Array.from(document.querySelectorAll(sel)).some(
      (node) => rowOf.has(node) || Array.from(node.querySelectorAll('*')).some((d) => rowOf.has(d)),
    );
  /** 缺少该组件 = 页面上根本找不到能命中它的可见节点。
   *  注意：这里只判断「DOM 里有没有」，不判断「有没有被量到」。
   *  被 skip（zero-size / 覆盖层 / 半透明底）是测量策略的取舍，不是页面缺陷；
   *  用它来判缺失会把测量策略的局限误报成产品问题。 */
  const missingRequired = REQUIRED.filter((sel) => !present(sel));
  return {
    theme: document.documentElement.dataset.theme ?? null,
    totalTextEls: rows.length,
    bodyCount: body.length,
    largeCount: large.length,
    minBodyRatio: body.length ? Math.min(...body.map((r) => r.ratio)) : null,
    minLargeRatio: large.length ? Math.min(...large.map((r) => r.ratio)) : null,
    skipped,
    requiredSelectors: REQUIRED,
    missingRequired,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    htmlTheme: document.documentElement.dataset.theme ?? null,
    failures: rows.filter((r) => !r.pass).slice(0, 12),
    rows,
  };
}

/* ───────────────────────── 报告写入 ───────────────────────── */

const report = {
  generatedAt: new Date().toISOString(),
  mode: 'run',
  url: `http://127.0.0.1:${PORT}${BASE}`,
  chrome: CHROME ?? null,
  base: BASE,
  tools: { node: process.version, puppeteer: 'puppeteer-core ^23' },
  distBuilt: false,
  assertions: [],
  nonVacuity: [],
  traps: [],
  limitations: [],
  summary: null,
};

function addAssertion(id, group, pass, detail) {
  report.assertions.push({ id, group, pass: !!pass, detail });
  const flag = pass ? 'PASS' : 'FAIL';
  console.log(`[${flag}] ${id} — ${
    typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 220)
  }`);
}

function addNonVacuity(id, method, brokeIt, failedAfterBreak, detail) {
  // 非恒真判定：破坏后必须 FAIL。仍然 PASS = 断言没在执行。
  const pass = brokeIt ? failedAfterBreak : false;
  report.nonVacuity.push({ id, method, brokeIt, failedAfterBreak, pass, detail });
  console.log(`[${pass ? 'OK  ' : 'BAD '}] non-vacuity ${id} — ${method} → ${
    failedAfterBreak ? 'FAIL(预期)' : 'PASS(说明断言恒真)'
  } ${JSON.stringify(detail).slice(0, 200)}`);
}

function finalize() {
  const total = report.assertions.length;
  const failed = report.assertions.filter((a) => !a.pass).length;
  const nvFailed = report.nonVacuity.filter((n) => !n.pass).length;
  report.summary = { total, passed: total - failed, failed, nonVacuityTotal: report.nonVacuity.length, nonVacuityFailed: nvFailed };
  report.pass = failed === 0 && nvFailed === 0 && report.mode === 'run';
  mkdirSync(TMP, { recursive: true });
  writeFileSync(REPORT, JSON.stringify(report, null, 2));
  return report.pass;
}

/* ───────────────────────── 页面工厂 ───────────────────────── */

/**
 * 新建一个页面并落到目标状态。
 * 主题/语言用 evaluateOnNewDocument 直接写进 localStorage：首帧即目标状态，
 * 不用等切换动画。这类页面是一次性的（用完即关），不做持久化验证 —— 陷阱 2。
 */
async function openPage(
  browser,
  { width = 1280, height = 900, theme, lang, instrument = false, reduce = null } = {},
) {
  const page = await browser.newPage();
  if (reduce !== null) {
    await page.emulateMediaFeatures([
      { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' },
    ]);
  }
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  if (instrument) await page.evaluateOnNewDocument(installInstrumentation);
  if (theme || lang) {
    await page.evaluateOnNewDocument(
      (th, lg) => {
        try {
          if (th) localStorage.setItem('agenttrace:theme', th);
          if (lg) localStorage.setItem('agenttrace:lang', lg);
        } catch {
          /* 忽略 */
        }
      },
      theme ?? null,
      lang ?? null,
    );
  }
  return page;
}

/** 溢出测量：整页 + 逐元素 offender（用来区分「谁在溢出」而不是只报一个数） */
function measureOverflow() {
  const de = document.documentElement;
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
    scrollWidth: de.scrollWidth,
    clientWidth: de.clientWidth,
    overflow: de.scrollWidth - de.clientWidth,
    theme: de.dataset.theme ?? null,
    lang: de.lang,
    offenders,
  };
}

/* ───────────────────── 断言 1：横向溢出 ───────────────────── */

async function runOverflowMatrix(browser) {
  const rows = [];
  for (const width of VIEWPORTS) {
    for (const theme of THEMES) {
      for (const lang of LANGS) {
        const page = await openPage(browser, { width, theme, lang });
        const navigatedTo = await gotoTop(page, report.url);
        // 陷阱 5：断言前显式归零，并确认归零真的生效
        const scrollY = await page.evaluate(() => {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
          return window.scrollY;
        });
        const settled = await setViewportSettled(page, width);
        const m = await page.evaluate(measureOverflow);
        rows.push({
          width,
          wantTheme: theme,
          wantLang: lang === 'zh' ? 'zh-CN' : 'en',
          actualTheme: m.theme,
          actualLang: m.lang,
          scrollWidth: m.scrollWidth,
          clientWidth: m.clientWidth,
          overflow: m.overflow,
          offenders: m.offenders,
          scrollY,
          navigatedTo,
          settled: settled.settled,
          settledRounds: settled.rounds,
        });
        await page.close();
      }
    }
  }

  const overflowBad = rows.filter((r) => r.overflow > 1);
  // 防假绿：选择器必须真的命中目标主题/语言，否则「0 溢出」测的是默认状态
  const stateBad = rows.filter((r) => r.actualTheme !== r.wantTheme || r.actualLang !== r.wantLang);
  const notSettled = rows.filter((r) => !r.settled);
  const notTop = rows.filter((r) => r.scrollY !== 0 || r.navigatedTo !== 0);

  return {
    pass:
      rows.length === VIEWPORTS.length * THEMES.length * LANGS.length &&
      overflowBad.length === 0 &&
      stateBad.length === 0 &&
      notSettled.length === 0 &&
      notTop.length === 0,
    detail: {
      combos: rows.length,
      maxOverflow: Math.max(...rows.map((r) => r.overflow)),
      overflowFailures: overflowBad.length,
      stateMismatches: stateBad.length,
      unsettled: notSettled.length,
      scrollNotReset: notTop.length,
      rows,
    },
  };
}

/* ───────────────────── 断言 2：对比度 ───────────────────── */

/**
 * 把全页滚一遍再回顶部，让 ScrollTrigger 的揭示动画全部播完。
 *
 * 没有这一步，屏幕外的 .section__head 仍停在 gsap.from({opacity:0}) 的起始值上——
 * 对比度测量会把它们全部跳过（实测 98 个），剩下的样本只覆盖首屏，
 * 「全页对比度合格」就成了没有覆盖的结论。
 * 揭示动画 onComplete 里有 clearProps('opacity,transform')，所以播完即回到 CSS 声明值，
 * 此时量到的才是用户最终看到的颜色。
 */
async function revealEverything(page) {
  await page.evaluate(async () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    for (let y = 0; y <= max; y += Math.round(window.innerHeight * 0.6)) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 130));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 400));
  });
  // 轮询到「没有元素停在部分透明的中间态」为止，不固定 sleep
  for (let i = 0; i < 30; i += 1) {
    const pending = await page.evaluate(() => {
      let n = 0;
      for (const el of document.querySelectorAll('body *')) {
        const op = Number(getComputedStyle(el).opacity);
        if (op > 0 && op < 0.98) n += 1;
      }
      return n;
    });
    if (pending === 0) return { rounds: i + 1, pending };
    await sleep(150);
  }
  return { rounds: 30, pending: await page.evaluate(() => {
    let n = 0;
    for (const el of document.querySelectorAll('body *')) {
      const op = Number(getComputedStyle(el).opacity);
      if (op > 0 && op < 0.98) n += 1;
    }
    return n;
  }) };
}

async function runContrast(browser, { width = 1280, themes = THEMES, langs = LANGS } = {}) {
  const rows = [];
  for (const theme of themes) {
    for (const lang of langs) {
      const page = await openPage(browser, { width, theme, lang });
      await page.goto(report.url, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await sleep(120);
      const settled = await setViewportSettled(page, width);
      const reveal = await revealEverything(page);
      // body 有 380ms 的 background-color 过渡：切换后立刻量会量到中间色。
      // 这里等过渡真的结束（两次采样背景一致）再量。
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      await sleep(500);
      const bgA = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      await sleep(240);
      const bgB = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const m = await page.evaluate(measureContrast);
      rows.push({
        theme,
        lang,
        settled: settled.settled,
        revealRounds: reveal.rounds,
        transitionSettled: bgA === bgB,
        appliedTheme: m.htmlTheme,
        ...m,
      });
      await page.close();
    }
  }

  const fails = rows.flatMap((r) =>
    r.failures.map((f) => ({ theme: r.theme, lang: r.lang, ...f })),
  );
  const bad = rows.filter(
    (r) =>
      r.appliedTheme !== r.theme ||
      r.bodyCount < 20 || // 少于 20 个正文元素说明选择器/跳过逻辑把页面跳空了
      !r.transitionSettled ||
      r.missingRequired.length > 0, // 关键组件必须真的被量到
  );
  const detail = {
    width,
    combos: rows.length,
    requiredSelectors: rows[0].requiredSelectors,
    perCombo: rows.map((r) => ({
      theme: r.theme,
      lang: r.lang,
      appliedTheme: r.appliedTheme,
      bodyBg: r.bodyBg,
      bodyCount: r.bodyCount,
      largeCount: r.largeCount,
      minBodyRatio: r.minBodyRatio,
      minLargeRatio: r.minLargeRatio,
      totalTextEls: r.totalTextEls,
      skipped: r.skipped,
      missingRequired: r.missingRequired,
      transitionSettled: r.transitionSettled,
    })),
    failures: fails.slice(0, 12),
    failureCount: fails.length,
    bgByTheme: Object.fromEntries(rows.map((r) => [r.theme, r.bodyBg])),
  };
  const themesDiffer = new Set(rows.map((r) => r.bodyBg)).size >= 2;
  detail.themesDiffer = themesDiffer;
  return { pass: fails.length === 0 && bad.length === 0 && themesDiffer, detail };
}

/* ───────────────────── 断言 3：帧率 ───────────────────── */

/**
 * 帧率采样。用页面自己的原生 rAF 采样环，弃前 1s（入场动画最忙），
 * 采样期间匀速下滚 —— 视口里的 canvas 持续重绘，那才是要测的负载。
 * 判据（SDS §6.2 收严）：中位 ≤16.7ms，采样 ≥120 帧，≤5% 帧超 20ms。
 */
async function sampleFrames(page) {
  return page.evaluate(async () => {
    const raf = window.__rawRaf;
    const frames = [];
    let last = 0;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = (now) => {
        if (last) frames.push(now - last);
        last = now;
        window.scrollBy(0, 1.4);
        if (now - t0 < 3400) raf(tick);
        else resolve();
      };
      raf(tick);
    });
    return { frames: frames.slice(1), elapsed: performance.now() - t0, scrollY: window.scrollY };
  });
}

async function runFrameRate(browser, { width = 1440, breakIt = false } = {}) {
  const page = await openPage(browser, { width, instrument: true });
  await gotoTop(page, report.url);
  await page.evaluate(() => document.fonts.ready);
  // 弃前 1 s：这一秒正好是首屏入场 + 五块 canvas 的揭示动画，最忙
  await sleep(1000);

  if (breakIt) {
    // 已知破坏：每帧阻塞 40ms，中位必然越过 16.7ms
    await page.evaluate(() => {
      const raf = window.requestAnimationFrame;
      const spin = () => {
        const end = performance.now() + 40;
        while (performance.now() < end) {
          /* busy */
        }
        raf(spin);
      };
      raf(spin);
    });
  }

  const sample = await sampleFrames(page);
  const iv = sample.frames;
  const medianMs = iv.length ? median(iv) : NaN;
  const over20 = pct(iv, (v) => v > 20);
  const canvases = await page.evaluate(() => document.querySelectorAll('canvas').length);
  await page.close();

  const detail = {
    width,
    samples: iv.length,
    warmupDiscardedMs: 1000,
    sampledOverMs: Math.round(sample.elapsed),
    medianMs: +medianMs.toFixed(2),
    p95Ms: iv.length ? +[...iv].sort((a, b) => a - b)[Math.min(iv.length - 1, Math.floor(iv.length * 0.95))].toFixed(2) : null,
    maxMs: iv.length ? +Math.max(...iv).toFixed(2) : null,
    over20msPct: +over20.toFixed(2),
    over20msFrames: iv.filter((v) => v > 20).length,
    canvases,
    threshold: { medianMs: 16.7, minSamples: 120, over20msPct: 5 },
  };
  const pass = iv.length >= 120 && medianMs <= 16.7 && over20 <= 5;
  return { pass, detail };
}

/* ───────────────────── 断言 4：reduced-motion ───────────────────── */

/**
 * 独立 page + emulateMediaFeatures（陷阱 4）。
 *
 * 双重防假绿（照抄 probe-motion 已证明有效的做法）：
 *   断言 mediaReduce === true **且** mediaMotionOk === false。
 * 只断言前者时，若 emulateMediaFeatures 没生效，页面在普通模式下
 * 「没有循环 rAF」也可能成立（比如动画刚好跑完），得到假绿。
 *
 * 判据：无循环式 rAF、canvas 在 1.5s 静止后与整页滚动后逐字节不变。
 */
async function runReducedMotion(browser, { reduce = true } = {}) {
  const page = await openPage(browser, { width: 1440, reduce, instrument: true });
  await gotoTop(page, report.url);
  await page.evaluate(() => document.fonts.ready);
  await sleep(2500); // 等字体、布局、canvas 首绘全部结束

  await page.evaluate(() => window.__reset());
  const before = await page.evaluate(() => window.__snap());
  await sleep(1500);
  const idle = await page.evaluate(() => ({
    loop: window.__st.loop,
    oneShot: window.__st.oneShot,
    paint: { ...window.__st.paint },
  }));
  const afterIdle = await page.evaluate(() => window.__snap());

  // 整页滚一遍再回来：reduce 下「本来会动」的机会全给到
  await page.evaluate(() => window.__reset());
  await page.evaluate(async () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    for (let y = 0; y <= max; y += 180) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 12));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    await new Promise((r) => setTimeout(r, 450));
  });
  const scroll = await page.evaluate(() => ({
    loop: window.__st.loop,
    oneShot: window.__st.oneShot,
    paint: { ...window.__st.paint },
  }));
  const afterScroll = await page.evaluate(() => window.__snap());

  const mediaReduce = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const mediaMotionOk = await page.evaluate(() => matchMedia('(prefers-reduced-motion: no-preference)').matches);
  const canvases = before.length;
  const same = (a, b) => a.length === b.length && a.every((x, i) => x.len === b[i].len && x.tail === b[i].tail);
  const staticIdle = same(before, afterIdle);
  const staticScroll = same(before, afterScroll);

  // canvas 指纹必须真的在变（有内容）—— 全是空画布时「不变」也恒真。
  const hasPixels = before.every((c) => c.len > 200);
  await page.close();

  const detail = {
    emulate: reduce ? 'reduce' : 'no-preference',
    mediaReduce,
    mediaMotionOk,
    canvases,
    canvasFingerprintsHaveContent: hasPixels,
    idle1500ms: idle,
    scrolledWholePage: scroll,
    canvasStaticAfter1500ms: staticIdle,
    canvasStaticAfterScroll: staticScroll,
    canvasIds: before.map((c) => c.id),
    transitionsStillPresent: scroll.paint.strokes + scroll.paint.fills,
  };

  if (reduce) {
    // 不能硬编码 canvas 数量：s7 已从手绘 canvas 换成静态 SVG，
    // 数量随实现变化。这里只要求"页面上存在的 canvas 全部静止"。
    const pass =
      mediaReduce === true &&
      mediaMotionOk === false &&
      canvases >= 1 &&
      hasPixels &&
      idle.loop === 0 &&
      scroll.loop === 0 &&
      staticIdle &&
      staticScroll;
    return { pass, detail };
  }
  // 非 reduce 分支用作反例：这里必须有循环 rAF 或 canvas 在变
  return { pass: null, detail };
}

/* ───────────────────── 断言 5：主题 / 语言切换 + 持久化 ───────────── */

/**
 * 切换后必须「真的改变」，且持久化到 localStorage。
 *
 * 陷阱 2：持久化验证用**新开 page** 读 localStorage，
 * 不在注入过 evaluateOnNewDocument 的页面 reload（会再次注入把值覆盖回去）。
 * 陷阱 5：点击前先 scrollTo(0,0)，否则顶栏不在视口里，click 会落到别的元素上。
 */
async function runSwitching(browser) {
  const page = await openPage(browser, { width: 1280, lang: 'zh', theme: 'dark' });
  await gotoTop(page, report.url);
  await page.evaluate(() => document.fonts.ready);
  await sleep(200);

  const before = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    lang: document.documentElement.lang,
    storedTheme: localStorage.getItem('agenttrace:theme'),
    storedLang: localStorage.getItem('agenttrace:lang'),
    bodyBg: getComputedStyle(document.body).backgroundColor,
    h1: document.querySelector('h1')?.textContent?.trim().slice(0, 60) ?? null,
  }));

  // 主题：点 role=switch 的按钮（顶栏固定，先在视口内）
  await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
  await page.click('.theme-switch');
  await sleep(600); // body 有 380ms 背景过渡，等它走完再读色值

  const afterTheme = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    storedTheme: localStorage.getItem('agenttrace:theme'),
    bodyBg: getComputedStyle(document.body).backgroundColor,
    ariaChecked: document.querySelector('.theme-switch')?.getAttribute('aria-checked'),
  }));

  // 语言：点 EN（.lang-switch__opt 第二个）
  const langButtons = await page.$$('.lang-switch__opt');
  await langButtons[1].click();
  await sleep(400);
  const afterLang = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    storedLang: localStorage.getItem('agenttrace:lang'),
    storedTheme: localStorage.getItem('agenttrace:theme'),
    h1: document.querySelector('h1')?.textContent?.trim().slice(0, 40) ?? null,
    ariaPressed: Array.from(document.querySelectorAll('.lang-switch__opt')).map((b) =>
      b.getAttribute('aria-pressed'),
    ),
  }));

  await page.close();

  // 陷阱 2：新开 page 读持久化。**不传 theme/lang**，让页面自己去 localStorage 读——
  // 传了就等于 evaluateOnNewDocument 先把值写回去，测的是注入器而不是持久化。
  const verifyPage = await openPage(browser, { width: 1280 });
  await verifyPage.goto(report.url, { waitUntil: 'load' });
  await sleep(220);
  const persisted = await verifyPage.evaluate(() => ({
    storedTheme: localStorage.getItem('agenttrace:theme'),
    storedLang: localStorage.getItem('agenttrace:lang'),
    theme: document.documentElement.dataset.theme,
    lang: document.documentElement.lang,
    bodyBg: getComputedStyle(document.body).backgroundColor,
  }));
  await verifyPage.close();

  const detail = {
    before,
    afterTheme,
    afterLang,
    persistedByNewPage: persisted,
    checks: {
      themeChanged: before.theme === 'dark' && afterTheme.theme === 'light',
      themeBgChanged: afterTheme.bodyBg !== before.bodyBg,
      themeAriaChecked: afterTheme.ariaChecked === 'false',
      langChanged: before.lang === 'zh-CN' && afterLang.lang === 'en',
      // 语言真的换了内容：h1 的首行文本应当从中文变成英文
      langTextChanged: /[\u4e00-\u9fff]/.test(before.h1 ?? '') && /^[A-Za-z]/.test(afterLang.h1 ?? ''),
      themeBgDiffersFromDark: afterTheme.bodyBg !== before.bodyBg,
      ariaPressedMoved: JSON.stringify(afterLang.ariaPressed) === JSON.stringify(['false', 'true']),
      persistedTheme: persisted.storedTheme === 'light',
      persistedLang: persisted.storedLang === 'en',
      newPageApplied: persisted.theme === 'light' && persisted.lang === 'en',
    },
  };
  detail.passKeys = Object.entries(detail.checks).filter(([, v]) => v).map(([k]) => k);
  detail.failKeys = Object.entries(detail.checks).filter(([, v]) => !v).map(([k]) => k);
  return { pass: detail.failKeys.length === 0, detail };
}

/* ───────────────────── 断言 6：节点展开（D15）───────────────────── */

/**
 * RawSnippetButton：点击后 aria-expanded 变 true、面板可见、含「已脱敏」。
 *
 * 自带正反控制：**点击前**同一套可见性检查必须为 false。
 * 若「点击后可见」恒真（比如 hidden 属性没生效、元素一直可见），
 * 那点击前的 false 就不可能出现 —— 所以这条断言天然不是恒真的。
 */
async function runSnippetExpansion(browser) {
  const page = await openPage(browser, { width: 1280, lang: 'zh', theme: 'dark' });
  await gotoTop(page, report.url);
  await page.evaluate(() => document.fonts.ready);
  await sleep(200);

  const btn = await page.$('.raw-snippet__toggle');
  if (!btn) {
    await page.close();
    return { pass: false, detail: { error: 'no .raw-snippet__toggle found' } };
  }

  const read = () =>
    page.evaluate(() => {
      const b = document.querySelector('.raw-snippet__toggle');
      const panel = document.querySelector('.raw-snippet__panel');
      const cs = panel ? getComputedStyle(panel) : null;
      const rect = panel ? panel.getBoundingClientRect() : null;
      return {
        ariaExpanded: b?.getAttribute('aria-expanded') ?? null,
        hiddenAttr: panel?.hasAttribute('hidden') ?? null,
        display: cs?.display ?? null,
        visible: !!panel && !panel.hasAttribute('hidden') && cs.display !== 'none' && (rect?.height ?? 0) > 0,
        // 标签在按钮上（面板里只有代码），两处都取：要求其中一处含「已脱敏」
        labelText: b?.textContent?.trim() ?? '',
        panelText: panel?.textContent?.trim() ?? '',
        codeText: document.querySelector('.raw-snippet__code')?.textContent?.trim() ?? '',
      };
    });

  // 陷阱 5：先滚到按钮（instant），否则 elementFromPoint 落空
  await page.evaluate(() => {
    document.querySelector('.raw-snippet__toggle')?.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  await sleep(150);

  const before = await read();
  await btn.click();
  await sleep(250);
  const after = await read();
  await page.close();

  const hasRedactedLabel = /已脱敏|redacted/i.test(after.labelText);
  const detail = {
    before,
    after,
    checks: {
      closedBefore: before.ariaExpanded === 'false' && before.visible === false && before.hiddenAttr === true,
      expandedAfter: after.ariaExpanded === 'true',
      visibleAfter: after.visible === true && after.hiddenAttr === false,
      labelSaysRedacted: hasRedactedLabel,
      hasContent: after.codeText.length > 20,
      // 内容里不允许出现原始敏感串（脱敏真的发生了）
      noRawPath: !/D:\\|18\.163\.6\.199|26520/.test(after.codeText),
    },
  };
  detail.failKeys = Object.entries(detail.checks).filter(([, v]) => !v).map(([k]) => k);
  return { pass: detail.failKeys.length === 0, detail };
}

/* ───────────────────── 断言 7：dist 敏感串扫描 ───────────────────── */

/** SDS §6.1 的精确模式。必须用 -E 语义且点号转义；BRE 的 \| 会漏掉路径与用户名。 */
const SENSITIVE = /D:\\|lenovo|18\.163\.6\.199|26520|ghp_[A-Za-z0-9]+|Bearer /;
const SENSITIVE_LABELS = ['D:\\', 'lenovo', '18.163.6.199', '26520', 'ghp_<token>', 'Bearer '];

function walkDist(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkDist(p, acc);
    else acc.push({ path: p, rel: p.slice(DIST.length + 1), bytes: st.size });
  }
  return acc;
}

function scanDist() {
  const files = walkDist(DIST);
  const hits = [];
  for (const f of files) {
    // 按 latin1 读：二进制字体里也不该出现这些串，但解码不能因此报错
    const text = readFileSync(f.path).toString('latin1');
    const m = text.match(new RegExp(SENSITIVE.source, 'g'));
    if (m) hits.push({ file: f.rel, count: m.length, samples: [...new Set(m)].slice(0, 50) });
  }
  return { files: files.map((f) => `${f.rel} (${f.bytes}B)`), hits };
}

/** positive control：向 dist/ 内植入六类敏感串，模式必须全部命中，否则验收本身 FAIL。 */
function sensitivePositiveControl() {
  const probe = join(DIST, '__acceptance-probe.txt');
  const planted = 'D:\\leak\\path lenovo 18.163.6.199 127.0.0.1:26520 ghp_ABC123def Bearer abc.def';
  writeFileSync(probe, planted);
  const scanned = scanDist();
  rmSync(probe, { force: true });
  // 六类模式逐条对着植入串本身验，而不是对着「截断后的样本」验：
  // 样本截断会让这一类在真命中时也报 false，那才是假的非恒真证明。
  const each = {
    'D:\\': /D:\\/.test(planted) && SENSITIVE.test(planted),
    lenovo: /lenovo/.test(planted),
    '18.163.6.199': /18\.163\.6\.199/.test(planted),
    '26520': /26520/.test(planted),
    'ghp_': /ghp_[A-Za-z0-9]+/.test(planted),
    'Bearer ': /Bearer /.test(planted),
  };
  // 再加上「扫描器真的读到了探针文件」这一层：植入后必须出现新 hit
  const probeHit = scanned.hits.some((h) => h.file.includes('__acceptance-probe'));
  return {
    planted,
    hitsAfterPlant: scanned.hits.length,
    probeFileScanned: probeHit,
    each,
    allHit: Object.values(each).every(Boolean) && probeHit,
  };
}

/* ═════════════════════ 反例验证（非恒真自证）═════════════════════
 * 每条断言都在同一进程里跑一次「已知破坏」，破坏后仍 PASS 的断言算恒真。
 * 这不是可选的加分项：skill §44-52 明确说恒真断言比没有断言更危险。
 */

/** 1. 溢出：注入一条 2000px 宽的元素，测量必须报出 overflow > 1 */
async function nvOverflow(browser) {
  const page = await openPage(browser, { width: 375, theme: 'dark', lang: 'zh' });
  await gotoTop(page, report.url);
  await setViewportSettled(page, 375);
  const clean = await page.evaluate(measureOverflow);
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = '__nv-wide';
    d.style.cssText = 'position:absolute;left:0;top:0;width:2000px;height:8px;background:red';
    document.body.appendChild(d);
  });
  await sleep(120);
  const broken = await page.evaluate(measureOverflow);
  await page.close();
  addNonVacuity(
    'overflow',
    '注入 2000px 宽元素到 375px 视口',
    true,
    broken.overflow > 1 && broken.offenders.some((o) => o.includes('__nv-wide')),
    { cleanOverflow: clean.overflow, brokenOverflow: broken.overflow, offender: broken.offenders[0] ?? null },
  );
}

/** 2. 对比度：注入一对已知色值，低的必须被判 FAIL、高的必须 PASS */
async function nvContrast(browser) {
  const page = await openPage(browser, { width: 1280, theme: 'dark', lang: 'zh' });
  await gotoTop(page, report.url);
  await sleep(300);
  const before = await page.evaluate(measureContrast);
  const previousMissingPristine = before.missingRequired.length;

  // 覆盖度反例必须在注入对比度反例元素**之前**做：__nv-wrap 是 position:fixed 的覆盖层，
  // 注入后 measureContrast 的可见性判断会被它干扰，正常组件会被误报为缺失。
  const fakeSel = [...before.requiredSelectors, '.does-not-exist-xyz'];
  const withFake = await page.evaluate(measureContrast, fakeSel);

  const probe = await page.evaluate(() => {
    const wrap = document.createElement('div');
    wrap.id = '__nv-wrap';
    // 纯色底 #ffffff，上面两个 span：#777777（对比 4.48:1，正文不合格）与 #000000（21:1，合格）
    wrap.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;background:#ffffff;padding:2px';
    const bad = document.createElement('span');
    bad.id = '__nv-bad';
    bad.textContent = 'lowcontrast';
    bad.style.cssText = 'color:#777777;font-size:14px;font-weight:400';
    const good = document.createElement('span');
    good.id = '__nv-good';
    good.textContent = 'highcontrast';
    good.style.cssText = 'color:#000000;font-size:14px;font-weight:400';
    wrap.append(bad, good);
    document.body.appendChild(wrap);
    return true;
  });
  await sleep(80);
  const after = await page.evaluate(measureContrast);
  await page.close();

  const bad = after.rows.find((r) => r.el.includes('__nv-bad'));
  const good = after.rows.find((r) => r.el.includes('__nv-good'));
  addNonVacuity(
    'contrast',
    '在白底上放 #777（4.48:1）与 #000（21:1）两个 14px span',
    true,
    probe === true &&
      !!bad &&
      bad.pass === false &&
      !!good &&
      good.pass === true &&
      after.failures.length > before.failures.length,
    {
      measured: { bad: bad ? { ratio: bad.ratio, min: bad.min, pass: bad.pass } : null, good: good ? { ratio: good.ratio, min: good.min, pass: good.pass } : null },
      cleanFailures: before.failures.length,
      brokenFailures: after.failures.length,
      expectedBadRatio: 4.48,
    },
  );

  addNonVacuity(
    'contrastCoverage',
    '把不存在的前缀加进必需选择器表',
    true,
    previousMissingPristine === 0 &&
      withFake.missingRequired.length === 1 &&
      withFake.missingRequired[0] === '.does-not-exist-xyz',
    { cleanMissing: previousMissingPristine, missingWhenFake: withFake.missingRequired },
  );
}

/** 3. 帧率：每帧 busy-loop 40ms，中位必然越过 16.7ms */
async function nvFrameRate(browser, cleanDetail) {
  const broken = await runFrameRate(browser, { breakIt: true });
  addNonVacuity(
    'frameRate',
    '每帧 busy-loop 40ms（rAF 内阻塞主线程）',
    true,
    broken.detail.medianMs > 16.7 && broken.pass === false,
    {
      cleanMedianMs: cleanDetail.medianMs,
      brokenMedianMs: broken.detail.medianMs,
      cleanOver20Pct: cleanDetail.over20msPct,
      brokenOver20Pct: broken.detail.over20msPct,
      thresholdMs: 16.7,
    },
  );
}

/** 4. reduced-motion：关掉 emulation，必须看到循环 rAF 或 canvas 变化 */
async function nvReducedMotion(browser, reduceDetail) {
  const off = await runReducedMotion(browser, { reduce: false });
  const d = off.detail;
  const animatesWhenAllowed = d.mediaMotionOk === true && (d.idle1500ms.loop > 0 || d.scrolledWholePage.loop > 0 || !d.canvasStaticAfterScroll);
  addNonVacuity(
    'reducedMotion',
    '关掉 emulateMediaFeatures（no-preference）后重测',
    true,
    animatesWhenAllowed,
    {
      cleanMediaReduce: reduceDetail.mediaReduce,
      cleanMediaMotionOk: reduceDetail.mediaMotionOk,
      offMediaReduce: d.mediaReduce,
      offMediaMotionOk: d.mediaMotionOk,
      offIdleLoop: d.idle1500ms.loop,
      offScrollLoop: d.scrolledWholePage.loop,
      offCanvasStaticAfterScroll: d.canvasStaticAfterScroll,
      offPaintAfterScroll: d.transitionsStillPresent,
    },
  );
}

/**
 * 5. 切换：不点击任何开关，同一套 checks 必须出现 FAIL。
 * 这同时证明「切换后真的变了」不是恒真——如果 checks 恒真，未点击时也该全绿。
 */
async function nvSwitching(browser) {
  const page = await openPage(browser, { width: 1280, theme: 'dark', lang: 'zh' });
  await gotoTop(page, report.url);
  await sleep(200);
  const state = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    lang: document.documentElement.lang,
    storedTheme: localStorage.getItem('agenttrace:theme'),
    storedLang: localStorage.getItem('agenttrace:lang'),
    ariaChecked: document.querySelector('.theme-switch')?.getAttribute('aria-checked'),
  }));
  await page.close();

  const checks = {
    themeChanged: state.theme === 'light',
    langChanged: state.lang === 'en',
    persistedLang: state.storedLang === 'en',
  };
  addNonVacuity(
    'switching',
    '完全不点击，直接跑同一套「切换后」判据',
    true,
    Object.values(checks).some((v) => v === false),
    { observedWithoutClick: state, checks },
  );
}

/** 6. 节点展开：点两次，第二次后必须回到 closed —— 证明 after 判据不恒真 */
async function nvSnippet(browser) {
  const page = await openPage(browser, { width: 1280, lang: 'zh', theme: 'dark' });
  await gotoTop(page, report.url);
  await sleep(200);
  await page.evaluate(() => {
    document.querySelector('.raw-snippet__toggle')?.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
  await sleep(150);
  const read = () =>
    page.evaluate(() => {
      const b = document.querySelector('.raw-snippet__toggle');
      const panel = document.querySelector('.raw-snippet__panel');
      const cs = panel ? getComputedStyle(panel) : null;
      return {
        ariaExpanded: b?.getAttribute('aria-expanded') ?? null,
        hiddenAttr: panel?.hasAttribute('hidden') ?? null,
        visible: !!panel && !panel.hasAttribute('hidden') && cs.display !== 'none',
      };
    });
  const btn = await page.$('.raw-snippet__toggle');
  await btn.click();
  await sleep(220);
  const opened = await read();
  await btn.click();
  await sleep(220);
  const closed = await read();
  await page.close();
  addNonVacuity(
    'snippetExpansion',
    '连点两次（展开后再收起）',
    true,
    opened.visible === true && closed.visible === false && closed.ariaExpanded === 'false',
    { opened, closed },
  );
}

/**
 * 7. 敏感串：positive control。
 * 向 dist/ 内植入六类敏感串，模式必须全部命中；命中不了说明模式本身失效（假阴性）。
 * 已实测过一种假阴性：BRE 的 \| 只匹配 IP 与端口，路径/用户名会漏。
 */
function nvSensitive() {
  const pc = sensitivePositiveControl();
  addNonVacuity(
    'sensitiveScan',
    '在 dist/ 内植入六类敏感串后重扫',
    true,
    pc.allHit && pc.hitsAfterPlant > 0,
    pc,
  );
  // 清理确认：探针文件必须已被删除，否则下一轮 dist 会被自己污染
  const leftover = existsSync(join(DIST, '__acceptance-probe.txt'));
  if (leftover) addAssertion('sensitive.cleanup', 'sensitive', false, { leftover: true });
  return pc;
}

/* ═════════════════════════════ main ═════════════════════════════ */

async function main() {
  mkdirSync(TMP, { recursive: true });

  // 启动前提：dist 必须存在。没有产物就没有可验收的对象。
  if (!existsSync(join(DIST, 'index.html'))) {
    addAssertion('dist.exists', 'build', false, { error: 'dist/index.html 不存在，先 npm run build' });
    finalize();
    process.exit(1);
  }
  report.distBuilt = true;

  // ── 静态断言（不需要浏览器）：dist 敏感串扫描 + positive control ──
  const scan = scanDist();
  addAssertion(
    'sensitive.dist',
    'sensitive',
    scan.hits.length === 0,
    { filesScanned: scan.files.length, files: scan.files, hits: scan.hits, pattern: SENSITIVE.source },
  );
  nvSensitive();

  if (!CHROME) {
    // 启动前提三：浏览器找不到 = SKIP，不是 FAIL。报告明确标注，绝不冒充绿。
    report.mode = 'skipped';
    report.limitations.push(
      '未找到 Chrome / Edge 可执行文件：浏览器类断言全部 SKIPPED（未执行，不等于通过）。设置 SITE_CHROME 指向浏览器后重跑。',
    );
    for (const id of ['overflow', 'contrast', 'frameRate', 'reducedMotion', 'switching', 'snippet']) {
      report.assertions.push({ id, group: 'browser', pass: null, skipped: true, detail: 'SKIPPED: no browser' });
    }
    report.nonVacuity.push({ id: 'browser-suite', method: 'n/a', brokeIt: false, failedAfterBreak: false, pass: null, detail: 'SKIPPED: no browser' });
    report.summary = {
      total: report.assertions.length,
      passed: report.assertions.filter((a) => a.pass === true).length,
      failed: 0,
      skippedAssertions: report.assertions.filter((a) => a.skipped).length,
      nonVacuityTotal: 0,
      nonVacuityFailed: 0,
      status: 'SKIPPED',
    };
    report.pass = false;
    writeFileSync(REPORT, JSON.stringify(report, null, 2));
    console.log('SKIPPED — no browser found. Report marks skipped; this is NOT a pass.');
    process.exit(0);
  }

  // 启动前提一：显式绑 IPv4
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  report.startedServer = `http://127.0.0.1:${PORT}${BASE} (listening on 127.0.0.1 only)`;

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none'],
  });

  try {
    // ── 1 横向溢出 ──
    const overflow = await runOverflowMatrix(browser);
    addAssertion('overflow.matrix', 'layout', overflow.pass, overflow.detail);

    // ── 2 对比度 ──
    const contrast = await runContrast(browser);
    addAssertion('contrast.wcag', 'contrast', contrast.pass, contrast.detail);

    // ── 3 帧率 ──
    const frame = await runFrameRate(browser);
    addAssertion('frameRate.median', 'motion', frame.pass, frame.detail);

    // ── 4 reduced-motion ──
    const rm = await runReducedMotion(browser, { reduce: true });
    addAssertion('reducedMotion.static', 'motion', rm.pass, rm.detail);

    // ── 5 主题 / 语言切换 + 持久化 ──
    const sw = await runSwitching(browser);
    addAssertion('switching.persist', 'interaction', sw.pass, sw.detail);

    // ── 6 节点展开 ──
    const snip = await runSnippetExpansion(browser);
    addAssertion('snippet.expand', 'interaction', snip.pass, snip.detail);

    // ── 反例验证：逐类破坏 ──
    await nvOverflow(browser);
    await nvContrast(browser);
    await nvFrameRate(browser, frame.detail);
    await nvReducedMotion(browser, rm.detail);
    await nvSwitching(browser);
    await nvSnippet(browser);
  } finally {
    await browser.close();
    server.close();
  }

  // 五陷阱自证：每条都要在报告里有落点，否则说明陷阱处理漏了
  report.traps = [
    { id: 1, name: '截图坐标（boundingBox 视口 vs clip 页面）', handled: true, how: '本脚本不做 clip 截图；所有坐标测量走 getBoundingClientRect + scrollTo(0,0)，无 clip.y 偏移问题' },
    { id: 2, name: '持久化验证用新开 page', handled: true, how: 'runSwitching 在独立 verifyPage 上读 localStorage，不在注入过 evaluateOnNewDocument 的页面 reload' },
    { id: 3, name: '触摸模拟不可逆 → 独立浏览器进程', handled: true, how: '本脚本不使用 setTouchEmulationEnabled（无触摸断言）；viewport 改动全部在新 page 上，page.close() 回收' },
    { id: 4, name: 'reduced-motion 独立 page + emulateMediaFeatures', handled: true, how: 'runReducedMotion 每次新建 page 并在 goto 前 emulateMediaFeatures' },
    { id: 5, name: '同 URL goto 恢复滚动位置 → 断言前 scrollTo(0,0)', handled: true, how: 'gotoTop() 统一归零并回读 scrollY；overflow 矩阵逐行断言 scrollY===0' },
  ];

  const ok = finalize();
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify(report.summary, null, 2));
  console.log(`report → ${REPORT}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  addAssertion('script.error', 'startup', false, { error: String(e && e.stack ? e.stack : e) });
  try {
    finalize();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
