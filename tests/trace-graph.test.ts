import { describe, expect, it } from 'vitest';
import { clampLabelX } from '../src/canvas/TraceGraph';

describe('TraceGraph 标签边界', () => {
  it('首尾节点的标签不越出画布', () => {
    const w = 640;
    const pad = 26;
    const maxW = 120;
    // 第一个节点在左内边距处，居中画 120px 标签会越界
    expect(clampLabelX(pad, w, maxW)).toBe(maxW / 2);
    // 最后一个节点在右内边距处
    expect(clampLabelX(w - pad, w, maxW)).toBe(w - maxW / 2);
    // 中间节点不动
    expect(clampLabelX(w / 2, w, maxW)).toBe(w / 2);
  });

  it('画布过窄时标签中心落在画布中点', () => {
    expect(clampLabelX(10, 40, 120)).toBe(20);
  });
});
