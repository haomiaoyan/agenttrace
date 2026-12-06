import { describe, expect, it } from 'vitest';
import { clampLabelX, splitCode } from '../src/canvas/TraceGraph';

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

  it('margin 把首尾标签从画布边缘往里收', () => {
    expect(clampLabelX(26, 640, 120, 8)).toBe(68);
    expect(clampLabelX(614, 640, 120, 8)).toBe(572);
    // 收完会小于标签宽度时退回居中，宁可贴边也不让标签反向溢出
    expect(clampLabelX(20, 130, 120, 8)).toBe(65);
  });
});

describe('TraceGraph 标签拆行', () => {
  it('D7 活干到底 拆成编号与标题', () => {
    expect(splitCode('D7 活干到底')).toEqual({ code: 'D7', text: '活干到底' });
    expect(splitCode('D12 加载时机')).toEqual({ code: 'D12', text: '加载时机' });
    expect(splitCode('G01 责任转嫁')).toEqual({ code: 'G01', text: '责任转嫁' });
  });

  it('以数字开头的普通标题不拆', () => {
    // 拆开会得到「15 / 条决策落成计划」，读起来是断的
    expect(splitCode('15 条决策落成计划')).toBeNull();
    expect(splitCode('先确认仓库存在')).toBeNull();
    expect(splitCode('README 与部署')).toBeNull();
  });
});
