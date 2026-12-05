/**
 * canvas 手绘的三个小工具：颜色、尺寸、重绘观察。
 *
 * 不引图形库（SDS §4.4：只允许 GSAP，canvas 全部手绘）。
 * 颜色不写死，从 tokens.css 计算后的 CSS 变量读——主题切换后重挂载即可换色。
 */

export type RGB = { r: number; g: number; b: number };

export type Palette = {
  accent: RGB;
  cool: RGB;
  text: RGB;
  text2: RGB;
  text3: RGB;
  line: RGB;
  /** stage 底色，用来给浮动标签画出不透明底，压住背后的网格 */
  surface: RGB;
};

const FALLBACK: Palette = {
  accent: { r: 79, g: 209, b: 165 },
  cool: { r: 121, g: 184, b: 255 },
  text: { r: 242, g: 244, b: 247 },
  text2: { r: 162, g: 171, b: 184 },
  text3: { r: 134, g: 143, b: 157 },
  line: { r: 242, g: 244, b: 247 },
  surface: { r: 5, g: 6, b: 10 },
};

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * 解析 `#rgb` / `#rrggbb` / `rgb()` / `rgba()`。
 * 其它形式（color-mix、oklch）返回 null，调用方回落到默认值——静默给出错误的颜色
 * 比回落更难发现，所以这里不做模糊匹配。
 */
export function parseColor(input: string): RGB | null {
  const s = input.trim();
  if (!s) return null;

  if (s[0] === '#') {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
      };
    }
    if (hex.length === 6) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
      };
    }
    return null;
  }

  const m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const parts = m[1].split(/[,/\s]+/).filter(Boolean);
    if (parts.length < 3) return null;
    return {
      r: clamp255(parseFloat(parts[0])),
      g: clamp255(parseFloat(parts[1])),
      b: clamp255(parseFloat(parts[2])),
    };
  }

  return null;
}

/** `rgba()` 字符串，alpha 直接写进第四位。 */
export function rgba(c: RGB, a = 1): string {
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

/** 两个颜色按 t 线性插值（0 = a，1 = b）。 */
export function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: clamp255(a.r + (b.r - a.r) * k),
    g: clamp255(a.g + (b.g - a.g) * k),
    b: clamp255(a.b + (b.b - a.b) * k),
  };
}

export function palette(canvas: HTMLCanvasElement): Palette {
  const cs = getComputedStyle(canvas);
  const read = (name: string, fb: RGB): RGB => parseColor(cs.getPropertyValue(name)) ?? fb;

  return {
    accent: read('--accent', FALLBACK.accent),
    cool: read('--cool', FALLBACK.cool),
    text: read('--text', FALLBACK.text),
    text2: read('--text-2', FALLBACK.text2),
    text3: read('--text-3', FALLBACK.text3),
    line: read('--line-strong', FALLBACK.line),
    surface: read('--bg-sunken', FALLBACK.surface),
  };
}

export type Fitted = {
  ctx: CanvasRenderingContext2D;
  /** CSS 像素宽高（draw 时直接用这两个值，不要再除 dpr） */
  w: number;
  h: number;
  dpr: number;
};

/**
 * 按 devicePixelRatio 调整后备缓冲，并把坐标系换算回 CSS 像素。
 * dpr 上限 2：再高的屏上多出的像素肉眼看不出，但填充成本翻倍。
 */
export function fitCanvas(canvas: HTMLCanvasElement): Fitted | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);

  // 只在真变了的时候改属性：每次赋值都会清空画布
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  return { ctx, w, h, dpr };
}

/**
 * 尺寸变化回调。ResizeObserver 观察 canvas 自身；老浏览器没有 RO 时退回 window resize。
 * 返回值解绑两者。
 */
export function observeResize(canvas: HTMLCanvasElement, cb: () => void): () => void {
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => cb());
    ro.observe(canvas);
    return () => ro.disconnect();
  }
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}

/** 元素在视口里的露出比例 0..1，用于「滚进来才开始动」。 */
export function revealProgress(el: Element): number {
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight || 1;
  // 顶边从 vh 走进 0.78vh 的过程中，0 → 1
  const span = Math.max(1, vh * 0.28);
  const p = (vh * 0.9 - r.top) / span;
  return Math.max(0, Math.min(1, p));
}

export function easeOutCubic(t: number): number {
  const k = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - k, 3);
}

/** 圆角矩形路径（path 只入栈，不 fill/stroke）。 */
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** 按可用宽度截断文本，超出加省略号。 */
export function clipText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}

/** 当前界面语言，canvas 里画的双语标签按它选。 */
export function currentLang(): 'zh' | 'en' {
  return document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

/**
 * canvas 的字体族。CSS 变量在 canvas font 里不可用，这里把 tokens.css 的
 * `--font-mono` 链条抄一份——两处必须一致，改动时一起改。
 */
export const MONO = "'Cascadia Mono', ui-monospace, 'SF Mono', Menlo, 'DejaVu Sans Mono', monospace";
export const SANS =
  "'Inter Tight', 'Segoe UI Variable Display', 'Segoe UI', system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif";
