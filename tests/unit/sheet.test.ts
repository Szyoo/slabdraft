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
    doc.features = (['hole', 'trapezoid', 'dovetail', 'liftFrame'] as const).map((k) =>
      createFeature(k, size),
    );
    doc.title.name = '书桌 <A>';
    const sheet = renderSheet(doc);
    expect(sheet.svg.startsWith('<svg')).toBe(true);
    expect(sheet.svg).toContain('书桌 &lt;A&gt;');
    expect(sheet.svg).toContain('燕尾槽：口30 底40 深8 筋高25');
    expect(sheet.svg).toContain('升降桌架 支架600×60');
    expect(sheet.svg).toContain('1200（可调 1000–1600）');
    expect(sheet.svg).toContain('8×Ø5 深15 螺丝孔');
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

describe('升降桌架只在反面视图', () => {
  it('正面不画，反面镜像后标注近侧支架', () => {
    const doc = createDocument();
    const f = createFeature('liftFrame', size);
    if (f.kind !== 'liftFrame') throw new Error();
    f.params.sideInset = 150;
    doc.features = [f];
    expect(buildPlan(doc, 'top').features).toHaveLength(0);
    const bottom = buildPlan(doc, 'bottom');
    const above = bottom.dims
      .filter((d) => d.side === 'above')
      .map((d) => Math.abs(d.p2.x - d.p1.x));
    expect(above).toContain(150);
    expect(above).toContain(1100);
  });
});

describe('项目文件', () => {
  it('v2 的桌腿升级为升降桌架', () => {
    const v2 = {
      ...createDocument(),
      version: 2,
      features: [
        {
          id: 'l1',
          kind: 'leg',
          face: 'bottom',
          placement: {
            x: { from: 'left', offset: 120 },
            y: { from: 'front', offset: 80 },
            rotation: 0,
          },
          params: { shape: 'rect', sizeX: 60, sizeY: 60, layout: 'corners' },
        },
      ],
    };
    const doc = parseDocument(JSON.stringify(v2));
    expect(doc.version).toBe(3);
    expect(doc.features[0]).toMatchObject({ kind: 'liftFrame', params: { sideInset: 120 } });
  });

  it('v1 的边缘缺口升级为桌沿矩形槽', () => {
    const v1 = {
      ...createDocument(),
      version: 1,
      features: [
        {
          id: 'n1',
          kind: 'notch',
          face: 'through',
          placement: {
            x: { from: 'center', offset: 0 },
            y: { from: 'back', offset: 0 },
            rotation: 0,
          },
          params: { side: 'back', width: 120, depth: 50, cornerRadius: 10 },
        },
      ],
    };
    const doc = parseDocument(JSON.stringify(v1));
    expect(doc.version).toBe(3);
    expect(doc.features[0]).toMatchObject({
      kind: 'rectCut',
      edge: 'back',
      params: { width: 120, height: 50, cornerRadius: 10 },
    });
  });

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
