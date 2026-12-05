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
 * 数字滚动（首屏三个计数）。
 *
 * 目标值不另开一份配置，直接从静态文本里解析：`08` → 前缀空、数字 08、后缀空。
 * 于是 i18n 仍是数字的唯一来源，两种语言共用同一串数字也不会漂移。
 *
 * 这里直接写 `textContent`，与 React 的文本 diff 是两套写入者。为了不留脏数据：
 * 起手把原文本记进 `data-rest`，清理时统一还原（见下方 teardown）。
 * 唯一的窗口是「动画进行中切换语言」——此时 React 认为文本没变、不会覆盖，
 * 而补间会在 1.15 s 内把数字带到同一个终值；三处计数在两种语言下是同一条数字串。
 */
function countUp(el: HTMLElement): void {
  const rest = (el.textContent ?? '').trim();
  const m = /^(\D*)(\d+)(\D*)$/.exec(rest);
  if (!m) return; // 不是「纯数字」就不碰，宁可不动也不能把文本改坏

  const [, prefix, digits, suffix] = m;
  const target = Number(digits);
  if (!Number.isFinite(target) || target <= 0) return;
  // 补零位数沿用静态文本：08 全程两位，15 全程两位
  const width = digits.length;

  el.dataset.rest = rest;

  const format = (n: number) => prefix + String(Math.round(n)).padStart(width, '0') + suffix;

  el.textContent = format(0);

  const obj = { v: 0 };
  gsap.to(obj, {
    v: target,
    duration: 1.15,
    ease: 'power2.out',
    onUpdate: () => {
      el.textContent = format(obj.v);
    },
    // 终值必须是静态文本本身，不能靠取整停在 14.6 上
    onComplete: () => {
      el.textContent = rest;
    },
  });
}

/**
 * 计数器文本是 GSAP 直接写进 textContent 的，revert 不会还原文本节点，
 * 这里把它交还给静态原文（`data-rest` 在 countUp 起手时记下）。
 */
function restoreCounters(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('[data-rest]').forEach((el) => {
    const rest = el.dataset.rest;
    if (rest !== undefined) el.textContent = rest;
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
