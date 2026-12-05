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
} from './kit';
import type { Fitted, Palette } from './kit';

export interface StageNode {
  id: string;
  label: { zh: string; en: string };
}

/**
 * s7 八阶段流程图。
 *
 * 形态：一条横贯画布的基线上排八个节点，节点之间用短箭头连。
 * 3 号与 6 号是「审查」节点——它们不是直链上的过场，而是会把流程打回去的关口，
 * 所以画成向下折回的回路：箭头回到前一个节点，边框用 accent 而不是 cool。
 * 这样「八阶段不是单向流水线，中间被独立审查打回两次」这件事在图上看得见。
 *
 * 逐节点点亮由挂载进度推进；指针悬停某个节点时其余节点压暗。
 */

const PAD = 30;
const REVEAL_MS = 1200;
const HIT_RADIUS = 22;

/** 这两个阶段会把流程退回上一步（plan-sds-review 的两轮独立审查）。 */
const LOOP_BACK = new Set([2, 5]);

/** 按宽度把标签折成最多 maxLines 行；中文按字、英文按词。 */
function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxW: number,
  lang: 'zh' | 'en',
  maxLines: number,
): string[] {
  const units = lang === 'zh' ? Array.from(text) : text.split(' ');
  const joiner = lang === 'zh' ? '' : ' ';
  const lines: string[] = [];
  let cur = '';

  for (const u of units) {
    const next = cur ? cur + joiner + u : u;
    if (ctx.measureText(next).width > maxW && cur) {
      lines.push(cur);
      if (lines.length === maxLines) return lines;
      cur = u;
    } else {
      cur = next;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

export function startStageFlow(
  canvas: HTMLCanvasElement,
  stages: StageNode[],
  opts?: { reduced?: boolean },
): () => void {
  const reduced = opts?.reduced === true;
  const lang = currentLang();

  let fit = fitCanvas(canvas);
  if (!fit) return () => {};
  let pal: Palette = palette(canvas);

  type Geo = { x: number; y: number; w: number; h: number; cy: number };
  let boxes: Geo[] = [];

  let progress = reduced ? 1 : 0;
  let hover = -1;
  let lastNow = 0;
  let unsubscribe: (() => void) | null = null;

  const layout = (f: Fitted) => {
    const n = Math.max(1, stages.length);
    const innerW = Math.max(1, f.w - PAD * 2);
    const gap = Math.min(26, Math.max(10, innerW * 0.03));
    const bw = Math.max(20, (innerW - gap * (n - 1)) / n);
    const bh = Math.min(74, Math.max(38, f.h * 0.34));
    const cy = PAD + Math.max(bh * 0.6, (f.h - PAD * 2) * 0.42);

    boxes = stages.map((_, i) => ({
      x: PAD + i * (bw + gap),
      y: cy - bh / 2,
      w: bw,
      h: bh,
      cy,
    }));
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

    const n = stages.length;
    if (n === 0 || boxes.length === 0) return;

    const lit = easeOutCubic(progress);
    // 每个节点依次点亮：第 i 个在 lit 的 [i/n, (i+1)/n] 段里完成
    const nodeLit = (i: number) => Math.max(0, Math.min(1, lit * n - i));

    const first = boxes[0];
    const midY = first.cy;

    // ── 基线 ──
    ctx.strokeStyle = rgba(pal.line, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD - 6, midY);
    ctx.lineTo(w - PAD + 6, midY);
    ctx.stroke();

    // ── 连接箭头：前一个盒子的右边到后一个的左边 ──
    for (let i = 0; i < n - 1; i++) {
      const a = boxes[i];
      const b = boxes[i + 1];
      const t = nodeLit(i + 1);
      if (t <= 0) continue;

      const x0 = a.x + a.w;
      const x1 = b.x;
      const xe = x0 + (x1 - x0) * t;
      const ax = (x0 + x1) / 2;

      ctx.strokeStyle = rgba(pal.cool, 0.25 + 0.4 * t);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x0, midY);
      ctx.lineTo(xe, midY);
      ctx.stroke();

      if (t > 0.92) {
        ctx.fillStyle = rgba(pal.cool, 0.75);
        ctx.beginPath();
        ctx.moveTo(x1 - 1, midY);
        ctx.lineTo(x1 - 6, midY - 3.4);
        ctx.lineTo(x1 - 6, midY + 3.4);
        ctx.closePath();
        ctx.fill();
      }

      // 打回回路：从节点底部折回到上一个节点的底部
      if (LOOP_BACK.has(i + 1) && t > 0.5) {
        const back = boxes[i];
        const yb = a.y + a.h + 16;
        const ybBack = back.y + back.h + 16;

        ctx.strokeStyle = rgba(pal.accent, 0.5 * t);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(ax, a.y + a.h);
        ctx.lineTo(ax, yb);
        ctx.lineTo(back.x + back.w / 2, ybBack);
        ctx.lineTo(back.x + back.w / 2, back.y + back.h);
        ctx.stroke();
        ctx.setLineDash([]);

        // 回指箭头
        ctx.fillStyle = rgba(pal.accent, 0.7 * t);
        ctx.beginPath();
        ctx.moveTo(back.x + back.w / 2, back.y + back.h);
        ctx.lineTo(back.x + back.w / 2 - 3.4, back.y + back.h + 6);
        ctx.lineTo(back.x + back.w / 2 + 3.4, back.y + back.h + 6);
        ctx.closePath();
        ctx.fill();
      }
    }

    // ── 节点 ──
    for (let i = 0; i < n; i++) {
      const b = boxes[i];
      const t = nodeLit(i);
      if (t <= 0) continue;

      const isHover = i === hover;
      const dim = hover >= 0 && !isHover ? 0.42 : 1;
      const isGate = LOOP_BACK.has(i);
      const edge = isGate ? pal.accent : pal.cool;

      ctx.globalAlpha = dim;

      ctx.fillStyle = rgba(pal.surface, 1);
      roundRect(ctx, b.x, b.y, b.w, b.h, 6);
      ctx.fill();
      ctx.strokeStyle = rgba(edge, (isHover ? 0.95 : 0.4) * t);
      ctx.lineWidth = isHover ? 1.6 : 1;
      ctx.stroke();

      const innerW2 = b.w - 12;
      const label = stages[i].label[lang];

      // 盒宽够就一行写标签；不够就只留序号，把文字交给下面能读的地方——
      // 宁可不写，也不能把汉字挤成一条竖线（10.5px 字在 25px 盒里就是这个结果）。
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const labelW = (() => {
        ctx.font = `10.5px ${SANS}`;
        return ctx.measureText(label).width;
      })();
      const fitsInOne = labelW <= innerW2;
      // 两行：按可用宽度对半折，够就两行放下
      const twoLineW = innerW2 * 2;
      const fitsInTwo = labelW <= twoLineW && b.w >= 40;

      if (fitsInOne || fitsInTwo) {
        ctx.font = `9px ${MONO}`;
        ctx.fillStyle = rgba(pal.text3, 0.85 * t);
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        ctx.fillText(String(i + 1).padStart(2, '0'), b.x + 6, b.y + 5);

        ctx.font = `10.5px ${SANS}`;
        ctx.fillStyle = rgba(isHover ? pal.text : pal.text2, 0.7 + 0.3 * t);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';

        const lines = wrapLines(ctx, label, innerW2, lang, fitsInOne ? 1 : 2);
        const lineH = 13;
        const startY = b.y + b.h / 2 + (lines.length - 1) * (lineH / 2) + 3;
        lines.forEach((line, k) => {
          ctx.fillText(clipText(ctx, line, innerW2), b.x + 6, startY + k * lineH);
        });
      } else {
        // 极窄：只留序号，居中大写，靠下方 DOM 里的 ol.flow 承担全部文字
        ctx.font = `11px ${MONO}`;
        ctx.fillStyle = rgba(isHover ? pal.text : pal.text3, 0.75 + 0.25 * t);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1).padStart(2, '0'), b.x + b.w / 2, b.y + b.h / 2);
      }

      ctx.globalAlpha = 1;
    }

    // ── 悬停：底部读出一句，「第几个、叫什么、是不是关口」 ──
    if (hover >= 0 && stages[hover]) {
      const b = boxes[hover];
      const isGate = LOOP_BACK.has(hover);
      const text = `${String(hover + 1).padStart(2, '0')} ${stages[hover].label[lang]}${
        isGate ? (lang === 'zh' ? ' · 独立审查' : ' · independent review') : ''
      }`;

      ctx.font = `10px ${MONO}`;
      const tw = Math.min(w - PAD * 2, ctx.measureText(text).width + 18);
      const bx = Math.max(PAD / 2, Math.min(w - tw - PAD / 2, b.x + b.w / 2 - tw / 2));
      const by = b.y + b.h + 30;

      ctx.fillStyle = rgba(pal.surface, 0.96);
      roundRect(ctx, bx, by, tw, 22, 6);
      ctx.fill();
      ctx.strokeStyle = rgba(pal.accent, 0.4);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `10px ${MONO}`;
      ctx.fillStyle = rgba(pal.text, 0.92);
      ctx.fillText(clipText(ctx, text, tw - 16), bx + 8, by + 11);
    }

    // ── 图例 ──
    // 只能画在上方空白带：figcaption 绝对定位在左下角，实测占 canvas 内
    // [331.4, 347.6]（canvas 高 358），画在底部会和它叠字。
    ctx.font = `8.5px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = rgba(pal.text3, 0.55);
    ctx.fillText(
      lang === 'zh' ? '虚线 = 审查退回上一步' : 'dashed = review sends it back',
      PAD,
      22,
    );
  };

  const hit = (cx: number, cy: number): number => {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const dx = Math.max(b.x - cx, 0, cx - (b.x + b.w));
      const dy = Math.max(b.y - cy, 0, cy - (b.y + b.h));
      if (dx * dx + dy * dy <= HIT_RADIUS * HIT_RADIUS) return i;
    }
    return -1;
  };

  const onFrame = (now: number) => {
    const dt = lastNow ? Math.min(64, now - lastNow) : 16;
    lastNow = now;

    progress = Math.min(1, progress + dt / REVEAL_MS);
    draw();
    if (progress >= 1) {
      unsubscribe?.();
      unsubscribe = null;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const next = hit(e.clientX - rect.left, e.clientY - rect.top);
    if (next === hover) return;
    hover = next;
    draw();
  };

  const onPointerLeave = () => {
    if (hover === -1) return;
    hover = -1;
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
  };
}
