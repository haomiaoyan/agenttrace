import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

/**
 * ScrollTrigger 注册时会起一条内部 rAF（ScrollTrigger.js 的 `_rafBugFix`），
 * 它的存在理由只是「有些浏览器在 rAF 队列为空时不重绘」，所以它永远不自己停：
 * `_rafBugFix` 每帧只做一件事——检查 `_enabled` 再排下一帧。
 *
 * 这会踩到本任务的硬约束（全项目只允许一个 rAF 循环）和 reduced-motion 下
 * 「无 rAF 调度」。实测（tools/probe-motion.mjs，reduce 模式、静止 1s）：这条循环
 * 排了 129 帧；把 ScrollTrigger 从构建里去掉后同一测量为 0 帧，因此确认是它。
 *
 * 处理：注册后立刻 disable，让循环当帧结束；只有真正要注册动画且用户没要求
 * 减少动效时，才在 matchMedia 的 motionOk 分支里 enable。清理时再 disable 回去。
 */
ScrollTrigger.disable();

/**
 * 把文本写进**已经存在的文本节点**，而不是 `el.textContent = v`。
 *
 * 实测（不是推测）：`textContent` 赋值会新建文本节点替换旧的，React 缓存的仍是
 * 旧节点；此后 React 的更新写到已脱离文档的节点上，DOM 永远停在 GSAP 最后写的值。
 * 验证方式：动画跑完后 `span.firstChild.parentNode !== span`（stillInDom: false），
 * 切到英文后 `span.textContent` 仍是被冻结的旧值，且 React 不会再纠正。
 *
 * 直接改 `nodeValue` 保住同一个节点，React 的引用继续有效。
 */
function setText(el: HTMLElement, value: string): void {
  const node = el.firstChild;
  if (node && node.nodeType === 3 /* TEXT_NODE */) {
    (node as Text).nodeValue = value;
    return;
  }
  // 没有文本子节点时才退回 textContent（本页三处计数都带静态文本，走不到这里）
  el.textContent = value;
}

/**
 * 数字滚动（首屏三个计数）。
 *
 * 与 React 的文本 diff 共享同一个节点，有两处必须小心，否则会**永久**错值
 * （不是 1.15 s 的临时错位）：
 *
 * 1. **写入方式**：用 setText() 直接改 `nodeValue`。`el.textContent = v` 会新建文本
 *    节点替换旧的，React 缓存的旧节点被断开，此后 React 的更新全落在游离节点上，
 *    DOM 冻结在 GSAP 最后写的值（实测 stillInDom: false）。
 * 2. **目标值来源**：只从 `data-to` 读，绝不从当前文本反推。切语言时 React 会重新
 *    渲染并给出新的 `data-to`；若从文本反推，会把 GSAP 之前写的旧值当成新目标。
 *
 * 文本只是动画输出，目标值由 React 通过属性持有。
 * 还原用 `data-rest`，且只在「节点上仍是我写的那个值」时才写回（见 restoreCounters）。
 */
function countUp(el: HTMLElement): void {
  const to = (el.dataset.to ?? '').trim();
  const m = /^(\D*)(\d+)(\D*)$/.exec(to);
  if (!m) return; // 不是「纯数字」就不碰，宁可不动也不能把文本改坏

  const [, prefix, digits, suffix] = m;
  const target = Number(digits);
  if (!Number.isFinite(target) || target <= 0) return;
  const width = digits.length;
  const format = (n: number) => prefix + String(Math.round(n)).padStart(width, '0') + suffix;

  // 静态文本（React 渲染的那份）作为还原目标
  const staticText = (el.textContent ?? '').trim();
  el.dataset.rest = staticText;

  let lastWritten = format(0);
  const track = (v: string) => {
    lastWritten = v;
    lastWrittenByEl.set(el, v);
    setText(el, v);
  };
  track(lastWritten);

  const obj = { v: 0 };
  gsap.to(obj, {
    v: target,
    duration: 1.15,
    ease: 'power2.out',
    onUpdate: () => track(format(obj.v)),
    // 终值取 format(target)，与 data-to 严格一致，不靠取整
    onComplete: () => track(format(target)),
  });
}

/** 每个计数元素「我最后写进去的文本」，清理时用来判断是否可以安全还原。 */
const lastWrittenByEl = new WeakMap<HTMLElement, string>();

/**
 * 计数器文本是 GSAP 写的，revert 不会还原文本节点，这里交还。
 *
 * 只在「节点上还挂着我写的那一个值」时才还原：若 React 已经把新语言的文本写进去了，
 * 无条件贴回 `data-rest` 会盖掉新值，而 React 认为文本没变、不再纠正 ⇒ 永久错值。
 */
function restoreCounters(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
    const rest = el.dataset.rest;
    const mine = lastWrittenByEl.get(el);
    if (rest !== undefined && mine !== undefined && el.textContent === mine) {
      setText(el, rest);
    }
    lastWrittenByEl.delete(el);
    delete el.dataset.rest;
  });
}

/**
 * 页面动效层（SDS §4.4.2）。
 *
 * 返回 `() => mm.revert()` 而不是 `kill()`：matchMedia 里注册的 timeline 与
 * ScrollTrigger 由这个 context 持有，`kill()` 只结束时间线，matchMedia 的
 * change 监听仍留在 window 上；系统主题一改，回调还会再跑一遍并重建 timeline。
 * revert 是官方 teardown，两者都清。
 *
 * reduce 分支什么都不注册：DOM 本来就是静态终态（CSS 没把任何内容预设成透明），
 * 不注册也就不会出现「内容永远看不见」。
 */
export function setupScrollAnimations(root: HTMLElement): () => void {
  const mm = gsap.matchMedia();

  mm.add(
    {
      motionOk: '(prefers-reduced-motion: no-preference)',
      // 宽屏位移大一点；窄屏只小幅上移，避免元素从屏幕外飞进来
      wide: '(min-width: 980px)',
    },
    (ctx) => {
      const { motionOk, wide } = ctx.conditions as { motionOk: boolean; wide: boolean };
      if (!motionOk) {
        // reduce 分支：一条 timeline 都不注册，ScrollTrigger 保持 disabled，
        // 页面因此没有任何 rAF 调度（canvas 那边也不订阅帧循环）。
        return;
      }

      // 有动画要注册，才把 ScrollTrigger 的滚动监听与重绘保活开起来
      ScrollTrigger.enable();

      const q = gsap.utils.selector(root);
      const dist = wide ? 26 : 14;

      // ── 首屏入场 ──
      // 只用 from：元素初始就可见，from 把它按到下方再送回去。
      // immediateRender 已在视口内的元素会立刻播，不需要 ScrollTrigger。
      const heroBits = q('[data-anim="hero"]');
      if (heroBits.length) {
        gsap.from(heroBits, {
          opacity: 0,
          y: dist,
          duration: 0.85,
          ease: 'power3.out',
          stagger: 0.07,
          // clearProps 把 inline 样式交还给 CSS，后续主题切换、语言切换不会带着残余
          onComplete: () => gsap.set(heroBits, { clearProps: 'opacity,transform' }),
        });
      }

      (q('[data-count]') as HTMLElement[]).forEach(countUp);

      // ── 各屏淡入 ──
      // 每屏两段：屏头先来，主体（stage / 表格 / 流程）随后。
      // 屏头用子元素做 stagger，让 kicker/标题/导语之间有先后，而不是整块一起淡。
      (q('section:not(#s1)') as HTMLElement[]).forEach((section) => {
        const head = Array.from(section.querySelectorAll('.section__head > *'));
        const body = Array.from(section.querySelectorAll('[data-reveal]'));

        if (head.length) {
          gsap.from(head, {
            opacity: 0,
            y: dist,
            duration: 0.7,
            ease: 'power3.out',
            stagger: 0.05,
            scrollTrigger: { trigger: section, start: 'top 78%', once: true },
            onComplete: () => gsap.set(head, { clearProps: 'opacity,transform' }),
          });
        }

        if (body.length) {
          gsap.from(body, {
            opacity: 0,
            y: dist,
            duration: 0.8,
            delay: 0.08,
            ease: 'power3.out',
            stagger: 0.06,
            scrollTrigger: { trigger: section, start: 'top 72%', once: true },
            onComplete: () => gsap.set(body, { clearProps: 'opacity,transform' }),
          });
        }
      });

      // ── s2 / s5 / s6 / s7 的节点高亮 ──
      // canvas 里的节点在挂载时已经逐段点亮；这里补的是「图进入视口」那一记高亮：
      // 从透明描边闪到 accent，再收回透明。留一条常驻描边会和 canvas 的四角刻度、
      // 网格叠成三层边框，所以终点必须是透明而不是半亮。
      (q('[data-figure]') as HTMLElement[]).forEach((fig) => {
        gsap.fromTo(
          fig,
          { boxShadow: 'inset 0 0 0 1px rgba(79,209,165,0)' },
          {
            boxShadow: 'inset 0 0 0 1px rgba(79,209,165,0.42)',
            duration: 0.55,
            ease: 'power2.out',
            yoyo: true,
            repeat: 1,
            scrollTrigger: { trigger: fig, start: 'top 76%', once: true },
            onComplete: () => gsap.set(fig, { clearProps: 'boxShadow' }),
          },
        );
      });

      // 字体加载完、canvas 尺寸定下来之后，trigger 的起止位置要重算一次
      void (document.fonts?.ready ?? Promise.resolve()).then(() => {
        ScrollTrigger.refresh();
      });

      // 这个返回值由 gsap 的 context 收下，mm.revert() 时回调（见 gsap-core.js 的
      // `_r.forEach(f => f(revert, context))`）。放在 context 里而不是外层：
      // 这样不只是卸载，连「运行时系统改成 reduce」导致 context 被 revert 时，
      // 计数器与被开启的 ScrollTrigger 也会一起收回来。
      return () => {
        restoreCounters(root);
        // 必须在 revert 之后 disable：revert 要操作还活着的 trigger。
        // 这一句让 ScrollTrigger 那条内部重绘保活 rAF 停在这一帧。
        ScrollTrigger.disable();
      };
    },
  );

  // SDS §4.4.2 的契约原文：返回 () => mm.revert()。
  // 不能写成 kill()——kill 只结束 timeline，matchMedia 的 change 监听会留在
  // window 上，系统主题一动回调还会再跑一遍并重建 timeline。
  // 计数器还原与 ScrollTrigger.disable 由上面 context 的清理函数承担。
  return () => mm.revert();
}
