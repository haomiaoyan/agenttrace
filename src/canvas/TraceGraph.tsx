import type { TraceEvent } from '../data/trace.types';
import { subscribeFrame } from '../lib/frameLoop';
import {
  MONO,
  SANS,
  clipText,
  currentLang,
  easeOutCubic,
  fitCanvas,
  observeResize,
  palette,
  rgba,
  roundRect,
  snap,
} from './kit';
import type { Fitted, Palette } from './kit';

/**
 * s2 / s5 / s6 共用的节点图：一条从左到右的调用链，节点按时间顺序排，
 * 纵向按节点 id 的哈希做确定性抖动——同一份数据每次绘制都落在同一位置，
 * 截图比对才有意义。
 *
 * 交互：指针靠近节点时高亮并浮出标题。链随挂载进度逐段点亮，点满即停止重绘
 * （退订共享帧循环），静止页面不该继续烧帧。
 */

type Node = { x: number; y: number; label: string };

const PAD = 26;
/** 揭示动画总时长（毫秒）。之后退订帧循环。 */
const REVEAL_MS = 1000;
const HIT_RADIUS = 20;

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * 居中绘制的标签：把中心夹在 [maxW/2, w-maxW/2]，首尾节点就不会被裁字。
 * margin 再往里收一点——不留边距时首节点的标签会顶到画布边缘（实测 1440 下
 * 起点只有 5px，紧贴四角刻度），看着像被切了一半。
 */
export function clampLabelX(x: number, w: number, maxW: number, margin = 0): number {
  const half = maxW / 2;
  if (w < maxW + margin * 2) return w / 2;
  return Math.max(half + margin, Math.min(w - half - margin, x));
}

/**
 * 标题形如「D7 活干到底」时拆成编号与正文，画成上下两行。
 * 只认 D/G/R + 1~2 位数字的前缀——「15 条决策落成计划」这种以数字开头的标题
 * 拆开会得到「15 / 条决策落成计划」，读起来是断的，所以不拆。
 */
export function splitCode(label: string): { code: string; text: string } | null {
  const m = /^([DGR]\d{1,2})\s+(\S.*)$/.exec(label.trim());
  return m ? { code: m[1], text: m[2] } : null;
}

/** 三次贝塞尔上取点，用来画「部分已点亮」的边。 */
function cubicAt(
  ax: number,
  ay: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  bx: number,
  by: number,
  t: number,
): [number, number] {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return [a * ax + b * cx1 + c * cx2 + d * bx, a * ay + b * cy1 + c * cy2 + d * by];
}

export function startTraceGraph(
  canvas: HTMLCanvasElement,
  events: TraceEvent[],
  opts?: { reduced?: boolean },
): () => void {
  const reduced = opts?.reduced === true;
  const lang = currentLang();

  let fit = fitCanvas(canvas);
  if (!fit) return () => {};
  let pal: Palette = palette(canvas);

  let nodes: Node[] = [];
  /** 线性进度 0..1；绘制时再套缓动，终态才能精确落在 1。 */
  let progress = reduced ? 1 : 0;
  let hover = -1;
  let lastNow = 0;
  let unsubscribe: (() => void) | null = null;

  const layout = (f: Fitted) => {
    const n = events.length;
    const innerW = Math.max(1, f.w - PAD * 2);
    const innerH = Math.max(1, f.h - PAD * 2);
    const cy = PAD + innerH / 2;
    const amp = Math.min(innerH * 0.3, 86);

    nodes = events.map((ev, i) => {
      const t = n <= 1 ? 0.5 : i / (n - 1);
      // 偶数索引偏一侧、奇数偏另一侧，形成来回的波形而不是一条直线
      const side = i % 2 === 0 ? 1 : -0.68;
      const jitter = 0.7 + hash01(ev.id) * 0.3;
      return {
        x: PAD + t * innerW,
        y: cy + Math.sin(i * 0.9 + hash01(ev.id) * Math.PI) * amp * side * jitter,
        // 标签用事件标题而不是工具名：一排 ops_bash 读不出任何信息，
        // 标题（如「G01 责任转嫁」）才是这一屏真正要讲的东西。
        label: ev.title.zh,
      };
    });
  };

  const measure = (): boolean => {
    const next = fitCanvas(canvas);
    if (!next) return false;
    fit = next;
    pal = palette(canvas);
    layout(fit);
    return true;
  };

  const draw = () => {
    if (!fit) return;
    const { ctx, w, h } = fit;
    ctx.clearRect(0, 0, w, h);

    const n = nodes.length;
    if (n === 0) return;

    const lit = easeOutCubic(progress);
    const lastIdx = Math.max(1, n - 1);
    const head = lit * lastIdx;

    // ── 边 ──
    for (let i = 0; i < n - 1; i++) {
      const seg = clamp01(head - i);
      if (seg <= 0) continue;

      const a = nodes[i];
      const b = nodes[i + 1];
      const mx = (a.x + b.x) / 2;
      const steps = Math.max(3, Math.ceil(20 * seg));

      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const t = (seg * k) / steps;
        const [px, py] = cubicAt(a.x, a.y, mx, a.y, mx, b.y, b.x, b.y, t);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = rgba(pal.cool, 0.12 + 0.34 * seg);
      ctx.lineWidth = 1.1;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // ── head 光点：整条链的「当前读到哪」 ──
    if (lit > 0.001 && lit < 0.999 && n > 1) {
      const i = Math.min(n - 2, Math.floor(head));
      const frac = head - i;
      const a = nodes[i];
      const b = nodes[i + 1];
      const mx = (a.x + b.x) / 2;
      const [px, py] = cubicAt(a.x, a.y, mx, a.y, mx, b.y, b.x, b.y, frac);

      const g = ctx.createRadialGradient(px, py, 0, px, py, 14);
      g.addColorStop(0, rgba(pal.accent, 0.55));
      g.addColorStop(1, rgba(pal.accent, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, 14, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = rgba(pal.accent, 0.95);
      ctx.beginPath();
      ctx.arc(px, py, 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // ── 节点 ──
    // 标签可用的横向宽度：拆两行的短标题按节点间距给，单行的长标题沿用旧口径。
    const pitch = (w - PAD * 2) / Math.max(1, n - 1);
    const maxWFor = (label: string): number =>
      splitCode(label)
        ? Math.min(132, Math.max(60, pitch * 0.92))
        : Math.min(120, (w - PAD * 2) / Math.max(2, n) + 46);

    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      const alpha = clamp01(head - i + 1);
      const isHover = i === hover;
      const r = isHover ? 6 : 4.6;

      if (alpha > 0) {
        ctx.beginPath();
        ctx.arc(nd.x, nd.y, r + 4, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(pal.accent, 0.22 * alpha);
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(nd.x, nd.y, r, 0, Math.PI * 2);
        ctx.fillStyle = rgba(pal.surface, 1);
        ctx.fill();
        ctx.strokeStyle = rgba(isHover ? pal.accent : pal.cool, 0.55 + 0.4 * alpha);
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(nd.x, nd.y, isHover ? 2.6 : 1.8, 0, Math.PI * 2);
        ctx.fillStyle = rgba(isHover ? pal.accent : pal.cool, 0.35 + 0.6 * alpha);
        ctx.fill();
      }

      // 标签一律放在「背离中心线」的一侧。
      // 之前放在朝中心线一侧（节点在中心线以上就写在下方），而波形在这里正好
      // 折回中心线，标签就压在曲线上（D2/D5/D8 都糊在线上）。
      // 标题形如「D7 活干到底」时拆两行：编号在上、标题在下，字号从 9.5 提到 10/12。
      if (alpha > 0.15) {
        const cy = PAD + Math.max(1, h - PAD * 2) / 2;
        const away = nd.y < cy ? -1 : 1;
        const maxW = maxWFor(nd.label);
        // 坐标对齐到设备像素：节点 x 是插值出来的小数（5 个节点、宽 637 时落在
        // 172.25 / 318.5），文字画在半像素上会被抗锯齿摊开，1x 屏上就是发虚。
        const cx = snap(clampLabelX(nd.x, w, maxW, 8), fit.dpr);
        const parts = splitCode(nd.label);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (parts && pitch >= 52) {
          const lineH = 14;
          const blockCy = snap(nd.y + away * (r + 8 + lineH), fit.dpr);

          ctx.font = `10px ${MONO}`;
          ctx.fillStyle = rgba(isHover ? pal.accent : pal.text3, 0.72 + 0.28 * alpha);
          ctx.fillText(parts.code, cx, blockCy - lineH / 2);

          ctx.font = `12px ${SANS}`;
          ctx.fillStyle = rgba(isHover ? pal.text : pal.text2, 0.62 + 0.38 * alpha);
          ctx.fillText(clipText(ctx, parts.text, maxW), cx, blockCy + lineH / 2);
        } else if (parts) {
          // 窄屏：节点间距不到 52px，两行标签会互相盖住，只留编号，
          // 标题交给悬停浮层——比挤成一团可读。
          ctx.font = `10px ${MONO}`;
          ctx.fillStyle = rgba(isHover ? pal.accent : pal.text3, 0.6 + 0.4 * alpha);
          ctx.fillText(parts.code, cx, snap(nd.y + away * (r + 8), fit.dpr));
        } else {
          // 无编号的标题（s2/s5）：走 SANS 而不是 MONO——MONO 链首的 Cascadia Mono
          // 没有中文字形，中文按字回退到雅黑，10px 下笔画糊成一团；11px 的 SANS
          // 直连雅黑，同字号明显更实。对比度也提了一档（text3 0.55 → text2 0.7）。
          ctx.font = `11px ${SANS}`;
          ctx.fillStyle = rgba(isHover ? pal.text : pal.text2, 0.7 + 0.3 * alpha);
          ctx.fillText(clipText(ctx, nd.label, maxW), cx, snap(nd.y + away * (r + 7), fit.dpr));
        }
      }
    }

    // ── 悬停浮层：标题（当前语言）+ 工具名 ──
    if (hover >= 0 && nodes[hover] && events[hover]) {
      const nd = nodes[hover];
      const ev = events[hover];

      ctx.font = `10px ${MONO}`;
      const title = ev.title[lang];
      const boxW = Math.min(w - PAD * 2, Math.max(140, ctx.measureText(title).width + 24));
      const boxH = 34;
      const bx = Math.max(PAD - 8, Math.min(w - boxW - PAD + 8, nd.x - boxW / 2));
      const above = nd.y > h / 2;
      // 下限：figcaption 绝对定位在左下角，压到它上面就是两层字叠在一起。
      // 上限：别顶出画布上沿。两个都要夹。
      const CAPTION_BAND = 30;
      const raw = above ? nd.y - 18 - boxH : nd.y + 18;
      const by = Math.max(6, Math.min(h - CAPTION_BAND - boxH, raw));

      ctx.fillStyle = rgba(pal.surface, 0.96);
      roundRect(ctx, bx, by, boxW, boxH, 7);
      ctx.fill();
      ctx.strokeStyle = rgba(pal.accent, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `10.5px ${SANS}`;
      ctx.fillStyle = rgba(pal.text, 0.94);
      ctx.fillText(clipText(ctx, title, boxW - 16), bx + 8, by + 7);
      ctx.font = `9px ${MONO}`;
      ctx.fillStyle = rgba(pal.text3, 0.9);
      ctx.fillText(clipText(ctx, ev.tool, boxW - 16), bx + 8, by + 20);
    }
  };

  const hit = (cx: number, cy: number): number => {
    let best = -1;
    let bestD = HIT_RADIUS * HIT_RADIUS;
    for (let i = 0; i < nodes.length; i++) {
      const dx = nodes[i].x - cx;
      const dy = nodes[i].y - cy;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  const onFrame = (now: number) => {
    const dt = lastNow ? Math.min(64, now - lastNow) : 16;
    lastNow = now;

    // 订阅后第一帧仍可能是 progress === 1（reduced 不会走到这里，但重挂时
    // progress 可能已经是 1），所以这里不假设 progress < 1。
    if (progress < 1) progress = Math.min(1, progress + dt / REVEAL_MS);
    draw();

    if (progress >= 1) {
      // 揭示结束：退订，页面静止时不再有帧回调
      unsubscribe?.();
      unsubscribe = null;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const next = hit(e.clientX - rect.left, e.clientY - rect.top);
    if (next === hover) return;
    hover = next;
    canvas.style.cursor = next >= 0 ? 'pointer' : '';
    // 悬停重绘是事件驱动的一次性绘制，不经过帧循环，reveal 结束后也照常工作
    draw();
  };

  const onPointerLeave = () => {
    if (hover === -1) return;
    hover = -1;
    canvas.style.cursor = '';
    draw();
  };

  const onResize = () => {
    if (measure()) draw();
  };

  const stopResize = observeResize(canvas, onResize);

  measure();
  if (reduced) {
    progress = 1;
    draw();
  } else {
    unsubscribe = subscribeFrame(onFrame);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
  }

  return () => {
    stopResize();
    unsubscribe?.();
    unsubscribe = null;
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.style.cursor = '';
  };
}
