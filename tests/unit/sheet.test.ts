import { describe, expect, it } from 'vitest';
import { placeDims } from '../../src/dimension';
import { parseDocument } from '../../src/export';
import { createFeature } from '../../src/features';
import { createDocument } from '../../src/model/document';
import { profileGroups, renderSheet } from '../../src/sheet';
import { buildPlan } from '../../src/views/plan';

const size = { width: 1400, depth: 700 };

describe('标注', () => {
  it('去重并按长度分层', () => {
    const placed = placeDims([
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 500, y: 0 }, side: 'above' },
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 200, y: 0 }, side: 'above' },
      { axis: 'x', p1: { x: 0, y: 10 }, p2: { x: 200, y: 10 }, side: 'above' },
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 0, y: 0 }, side: 'above' },
    ]);
    expect(placed.map((d) => d.tier)).toEqual([0, 1]);
    expect(placed[0]?.p2.x).toBe(200);
  });
});

describe('平面视图', () => {
  it('反面视图镜像，右侧定位从反面看在左侧', () => {
    const doc = createDocument();
    const f = createFeature('hole', size);
    f.face = 'bottom';
    f.placement = {
      x: { from: 'right', offset: 100 },
      y: { from: 'front', offset: 100 },
      rotation: 0,
    };
    doc.features = [f];
    const bottom = buildPlan(doc, 'bottom');
    expect(bottom.features[0]?.instances[0]?.origin).toEqual({ x: 100, y: 100 });
    const xDim = bottom.dims.find((d) => d.side === 'above');
    expect(xDim?.p1.x).toBe(0);
    // 反面特征在正面视图中为虚线，且不在正面标注
    const top = buildPlan(doc, 'top');
    expect(top.features[0]?.visible).toBe(false);
    expect(top.dims.filter((d) => d.side === 'above')).toHaveLength(0);
  });
});

describe('图纸', () => {
  it('生成 SVG 并选出合适比例', () => {
    const doc = createDocument();
    doc.features = [createFeature('hole', size), createFeature('notch', size)];
    doc.title.name = '书桌 <A>';
    const sheet = renderSheet(doc);
    expect(sheet.svg.startsWith('<svg')).toBe(true);
    expect(sheet.svg).toContain('书桌 &lt;A&gt;');
    expect(sheet.scale).toBeGreaterThanOrEqual(10);
    expect(sheet.scale).toBeLessThanOrEqual(20);
  });

  it('A3 比 A4 比例更大', () => {
    const doc = createDocument();
    const a4 = renderSheet(doc).scale;
    doc.title.paper = 'A3';
    expect(renderSheet(doc).scale).toBeLessThan(a4);
  });

  it('相同剖面的边合并', () => {
    const doc = createDocument();
    doc.edges.front = { kind: 'roundTop', r: 5 };
    expect(profileGroups(doc).map((g) => g.label)).toEqual(['前边', '后/左/右边']);
  });
});

describe('项目文件', () => {
  it('保存后可以读回', () => {
    const doc = createDocument();
    doc.features = [createFeature('slot', size)];
    expect(parseDocument(JSON.stringify(doc))).toEqual(doc);
  });

  it('拒绝无效文件', () => {
    expect(() => parseDocument('{')).toThrow('JSON');
    expect(() => parseDocument('{"version":99}')).toThrow('版本');
  });
});
