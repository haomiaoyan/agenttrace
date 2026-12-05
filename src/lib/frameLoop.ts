/**
 * 全项目唯一的 rAF 循环（SDS §4.4.2）。
 *
 * 为什么要有这一层：直接在每个 canvas 模块里写 requestAnimationFrame 循环，
 * 五个 canvas 就是五条并行循环，各自按自己的节奏重绘，页面滚动时互相抢帧。
 * 这里只留一个循环，所有模块订阅，空集时立刻 cancel——页面静止时不烧 CPU。
 *
 * 注意这里只管「持续动画帧」。滚动事件里的一次性 coalescing
 * （`if (!raf) raf = requestAnimationFrame(measure)`，见 useScrolled 等）
 * 不是循环，它们在回调里把 raf 置 0、不再重排，不属于本契约的范围。
 */

type FrameCallback = (now: number) => void;

const subscribers = new Set<FrameCallback>();
let frameId = 0;

function tick(now: number): void {
  // 先清 id：回调里退订时不应该去 cancel 一个已经过去的帧
  frameId = 0;

  // 快照遍历：回调内部可能订阅/退订，直接遍历 Set 会漏掉或重复调用
  const list = Array.from(subscribers);
  for (const cb of list) {
    if (subscribers.has(cb)) cb(now);
  }

  // 有回调在 tick 里新订阅了自己，就不要再排一帧（那一帧已经排了）
  if (subscribers.size > 0 && frameId === 0) {
    frameId = requestAnimationFrame(tick);
  }
}

/**
 * 订阅共享帧循环。返回值是退订函数；最后一个订阅者退订时停掉 rAF。
 */
export function subscribeFrame(cb: FrameCallback): () => void {
  subscribers.add(cb);
  if (frameId === 0) frameId = requestAnimationFrame(tick);

  let active = true;
  return () => {
    // 幂等：重复调用同一个退订函数不能把别人的循环停掉
    if (!active) return;
    active = false;
    subscribers.delete(cb);
    if (subscribers.size === 0 && frameId !== 0) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
  };
}
