import { subscribeFrame } from '../lib/frameLoop';
import {
  MONO,
  clipText,
  easeOutCubic,
  fitCanvas,
  observeResize,
  palette,
  rgba,
  roundRect,
  snap,
} from './kit';
import type { Fitted, Palette } from './kit';

export interface RepoNode {
  id: string;
  lastCommit: string;
  commitCount: number;
}

/**
 * s3 仓库图谱：16 个仓库按 commit 数排成横向条形，条长 = commit 相对量。
 * 条本身是「活跃度」，右端小方块是「最后一次提交」的位置标记。
 *
 * 交互：指针移到某一行时高亮该行并浮出 commit 数与日期。
 * 这里不用 canvas 的 click——可访问性由 DOM 里的等价文本承担（见 App s3），
 * canvas 只做视觉增强，不给它接管焦点。
 */

const PAD = 22;
const ROW_GAP_MIN = 12;
const REVEAL_MS = 900;
const LABEL_W_RATIO = 0.34;
const HIT_RADIUS = 14;
/**
 * figcaption 绝对定位在左下角（CSS: bottom 10px，10.5px 字号 ≈ 16px 行高）。
 * 实测它在 canvas 内占 [331.4, 347.6]（canvas 高 358），所以绘图区底部必须让出这一段，
 * 否则最后一行仓库名会压在图注上（实测压了 4px）。
 */
const CAPTION_RESERVE = 38;

export function startRepoGraph(
  canvas: HTMLCanvasElement,
  repos: RepoNode[],
  opts?: { reduced?: boolean },
): () => void {
  const reduced = opts?.reduced === true;

  let fit = fitCanvas(canvas);
  if (!fit) return () => {};
  let pal: Palette = palette(canvas);

  const maxCount = Math.max(1, ...repos.map((r) => r.commitCount));
  /**
   * 每行的几何，resize 时重算。
   * stacked = true 时仓库名在条的上方独占一行——窄屏下标签带只有 100px 出头，
   * 最长的 'software-schoolwork-lifemap' 要 158px，并排必然压到条上（实测 375/1024 两档）。
   */
  let rows: {
    nameY: number;
    y: number;
    h: number;
    barX: number;
    barW: number;
    end: number;
    stacked: boolean;
  }[] = [];

  let progress = reduced ? 1 : 0;
  let hover = -1;
  let lastNow = 0;
  let unsubscribe: (() => void) | null = null;

  const layout = (f: Fitted) => {
    const n = repos.length;
    // 顶部留 18px 给 0..max 刻度，底部留够 figcaption 的高度（caption 绝对定位在
    // 左下角，canvas 内容压上去会互相盖住）
    const top = PAD + 18;
    const bottom = f.h - CAPTION_RESERVE;
    const avail = Math.max(1, bottom - top);
    const rowH = Math.min(26, Math.max(9, avail / Math.max(1, n) - 4));
    const gap = Math.max(2, Math.min(ROW_GAP_MIN, (avail - rowH * n) / Math.max(1, n - 1)));

    // 先量最长的仓库名：放不进左侧标签带就改用「名在上、条在下」的堆叠行
    const mctx = canvas.getContext('2d');
    let widest = 0;
    if (mctx) {
      mctx.font = `10px ${MONO}`;
      widest = repos.reduce((m, r) => Math.max(m, mctx.measureText(r.id).width), 0);
    }
    /**
     * 标签带只按「最长仓库名 + 26px 间隙」给，不按比例给。
     * 之前是 max(52, w*0.34)：1440 视口下宽 1310，标签带 445px，
     * 而最长名 software-schoolwork-lifemap 实测只占 168px，条形起点被推到 x=467，
     * 左边空出近 300px（截图里名字和条形像两栏各说各话）。
     * 上限仍保留 0.34 的比例，窄屏才不会把条形挤没。
     */
    const inlineBand = Math.min(Math.max(52, f.w * LABEL_W_RATIO), widest + 26);
    const stacked = widest > inlineBand - 12;

    const barX = stacked ? PAD : PAD + inlineBand;
    // 右侧要给两样东西留位置：commit 数（约 42px）和悬停时的日期（约 64px）。
    // 之前只留 42px，日期用 textAlign:right 画在 w-PAD，条形拉满时就压在数字上。
    const NUM_GUTTER = 42;
    const DATE_GUTTER = 68;
    const barW = Math.max(20, f.w - barX - PAD - NUM_GUTTER - DATE_GUTTER);

    // 堆叠时每行要额外撑出一行文字的高度；行数固定 16，行高按可用高度重算
    const rowStep = stacked ? Math.max(14, avail / Math.max(1, n)) : rowH + gap;
    const barH = stacked ? Math.min(7, Math.max(4, rowStep * 0.3)) : rowH;

    rows = repos.map((_, i) => {
      const nameY = top + i * rowStep;
      return {
        nameY,
        y: stacked ? nameY + 11 : nameY,
        h: barH,
        barX,
        barW,
        end: barX + barW,
        stacked,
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

    const n = repos.length;
    if (n === 0 || rows.length === 0) return;

    const lit = easeOutCubic(progress);

    // 表头：commit 数的刻度线（0 与 max），给条长一个参照。
    // 竖线只画到条形区的上下沿——之前下端画到 h - CAPTION_RESERVE + 6，
    // 比最后一行条形多出 14px，截图里两条竖线在底部吊着一截没有落点的尾巴。
    const geo = rows[0];
    const lastRow = rows[rows.length - 1];
    const plotTop = geo.y;
    const plotBot = lastRow.y + lastRow.h;
    ctx.strokeStyle = rgba(pal.line, 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(geo.barX, plotTop);
    ctx.lineTo(geo.barX, plotBot);
    ctx.moveTo(geo.end, plotTop);
    ctx.lineTo(geo.end, plotBot);
    ctx.stroke();

    ctx.font = `8.5px ${MONO}`;
    ctx.fillStyle = rgba(pal.text3, 0.7);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('0', geo.barX, plotTop - 4);
    ctx.textAlign = 'right';
    ctx.fillText(String(maxCount), geo.end, plotTop - 4);

    for (let i = 0; i < n; i++) {
      const r = rows[i];
      const repo = repos[i];
      const isHover = i === hover;
      const lag = i / Math.max(1, n);
      // 每行按序号错开一点，整体像被扫过一遍而不是一起亮
      const rowLit = Math.max(0, Math.min(1, (lit - lag * 0.35) / 0.65));

      const frac = repo.commitCount / maxCount;
      const fullW = Math.max(3, r.barW * frac);
      const wNow = fullW * rowLit;

      // 行底槽
      ctx.fillStyle = rgba(pal.line, isHover ? 0.24 : 0.13);
      roundRect(ctx, r.barX, r.y, r.barW, r.h, 3);
      ctx.fill();

      // 已填充部分：短条用 accent，长条渐变到 cool，读得出量级差不只用长度
      if (wNow > 0.5) {
        const g = ctx.createLinearGradient(r.barX, 0, r.barX + Math.max(1, wNow), 0);
        g.addColorStop(0, rgba(pal.accent, isHover ? 0.95 : 0.8));
        g.addColorStop(1, rgba(pal.cool, isHover ? 0.85 : 0.6));
        ctx.fillStyle = g;
        roundRect(ctx, r.barX, r.y, wNow, r.h, 3);
        ctx.fill();
      }

      // 右端标记：commit 数的数值位
      if (rowLit > 0.6) {
        ctx.font = `9px ${MONO}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = rgba(isHover ? pal.text : pal.text2, 0.55 + 0.45 * rowLit);
        ctx.fillText(String(repo.commitCount), r.end + 8, snap(r.y + r.h / 2, fit.dpr));
      }

      // 仓库名：堆叠模式下走上一行，并排模式下与条同高
      ctx.font = `${isHover ? 10.5 : 10}px ${MONO}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = r.stacked ? 'top' : 'middle';
      ctx.fillStyle = rgba(isHover ? pal.text : pal.text2, 0.6 + 0.4 * rowLit);
      const nameMax = r.stacked ? w - PAD * 2 - 34 : r.barX - PAD - 10;
      // 行高是除出来的（avail/n），行中心常落在 .5 上；对齐设备像素再写，避免 1x 下发虚
      ctx.fillText(
        clipText(ctx, repo.id, nameMax),
        PAD,
        snap(r.stacked ? r.nameY : r.y + r.h / 2, fit.dpr),
      );

      // 日期：只在悬停时浮出，固定画在 commit 数右侧的独立栏里，
      // 不与数字或条形共用 x 区间（之前右对齐到 w-PAD 会和数字叠在一起）。
      if (isHover) {
        ctx.font = `9px ${MONO}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = r.stacked ? 'top' : 'middle';
        ctx.fillStyle = rgba(pal.accent, 0.9);
        ctx.fillText(
          repo.lastCommit,
          r.barX + r.barW + 44,
          snap(r.stacked ? r.nameY : r.y + r.h / 2, fit.dpr),
        );
      }
    }

    // 悬停时补一条高亮底线，让「点在哪一行」没有歧义
    if (hover >= 0 && rows[hover]) {
      const r = rows[hover];
      ctx.strokeStyle = rgba(pal.accent, 0.5);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD, r.stacked ? r.nameY + 6 : r.y + r.h / 2);
      ctx.lineTo(w - PAD, r.stacked ? r.nameY + 6 : r.y + r.h / 2);
      ctx.stroke();
    }

  };

  // 行是通栏的，只有 y 决定命中；x 不参与，指针在画布任何横向位置都算
  const hit = (cy: number): number => {
    // repos 为空时 rows 也是空的；Phase 3 换成真实数据后这一步会真的走到
    if (!rows.length) return -1;

    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const d = Math.abs(cy - (r.stacked ? r.nameY + 6 : r.y + r.h / 2));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const rowPitch = rows[1] ? rows[1].nameY - rows[0].nameY : rows[0].h;
    return bestD <= HIT_RADIUS + Math.max(rows[0].h, rowPitch) / 2 ? best : -1;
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
    const next = hit(e.clientY - rect.top);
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
    // reduce 下也要能看每行的最后提交日期（日期只在悬停时画）。
    // 悬停重绘是事件驱动的一次绘制，不订阅帧循环、没有任何补间。
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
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
