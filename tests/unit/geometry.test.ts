import { describe, expect, it } from 'vitest';
import {
  createFeature,
  featureCallout,
  featureInstances,
  liftFrameIssues,
  liftFrameLayout,
  resolvePlacement,
} from '../../src/features';
import { outlinePath, straightEdge } from '../../src/geometry/outline';
import { type Path, toSvgD, transformPath } from '../../src/geometry/path';
import { profileInset, profilePath } from '../../src/geometry/profile';
import { createBoard } from '../../src/model/document';

const size = { width: 1400, depth: 700 };

function points(path: Path) {
  return path.flatMap((s) => (s.k === 'Z' ? [] : [s.p]));
}

describe('路径变换', () => {
  it('镜像后圆弧方向翻转', () => {
    const arc: Path = [
      { k: 'M', p: { x: 0, y: 0 } },
      { k: 'A', rx: 5, ry: 5, rot: 0, large: 0, sweep: 1, p: { x: 5, y: 5 } },
    ];
    const m = transformPath(arc, { a: -1, b: 0, c: 0, d: 1, e: 10, f: 0 });
    expect(m[1]).toMatchObject({ sweep: 0, p: { x: 5, y: 5 } });
    expect(toSvgD(m)).toBe('M10 0A5 5 0 0 0 5 5');
  });
});

describe('外形', () => {
  it('矩形圆角与倒角', () => {
    const doc = createBoard();
    doc.corners = [
      { kind: 'radius', r: 50 },
      { kind: 'chamfer', c: 20 },
      { kind: 'square' },
      { kind: 'square' },
    ];
    const path = outlinePath(doc);
    expect(path[0]).toEqual({ k: 'M', p: { x: 50, y: 0 } });
    expect(path.filter((s) => s.k === 'A')).toHaveLength(1);
    expect(points(path)).toContainEqual({ x: 1400, y: 20 });
    expect(straightEdge(doc, 'front')).toEqual([
      { x: 50, y: 0 },
      { x: 1380, y: 0 },
    ]);
  });

  it('角部尺寸超过半边长时限幅', () => {
    const doc = createBoard();
    doc.corners = [
      { kind: 'radius', r: 9999 },
      { kind: 'square' },
      { kind: 'square' },
      { kind: 'square' },
    ];
    expect(outlinePath(doc)[0]).toEqual({ k: 'M', p: { x: 350, y: 0 } });
  });

  it('圆形没有直边', () => {
    const doc = createBoard();
    doc.outline = { kind: 'circle', diameter: 800 };
    expect(straightEdge(doc, 'front')).toBeNull();
    expect(points(outlinePath(doc))).toContainEqual({ x: 800, y: 400 });
  });
});

describe('特征', () => {
  it('定位基准', () => {
    const pl = {
      x: { from: 'right' as const, offset: 100 },
      y: { from: 'center' as const, offset: -50 },
      rotation: 0,
    };
    expect(resolvePlacement(pl, size)).toEqual({ x: 1300, y: 300 });
  });

  it('阵列展开', () => {
    const f = createFeature('hole', size);
    f.placement = {
      x: { from: 'left', offset: 100 },
      y: { from: 'front', offset: 100 },
      rotation: 0,
    };
    f.array = { countX: 3, countY: 2, pitchX: 200, pitchY: 300 };
    const inst = featureInstances(f, size);
    expect(inst).toHaveLength(6);
    expect(inst[5]?.origin).toEqual({ x: 500, y: 400 });
    expect(featureCallout(f)).toBe('6×Ø60 通');
  });

  it('桌沿矩形槽贴在所在边上并朝板内切入', () => {
    const f = createFeature('rectCut', size);
    if (f.kind !== 'rectCut') throw new Error();
    f.edge = 'left';
    f.params = { width: 100, height: 40, cornerRadius: 0 };
    f.placement.y = { from: 'front', offset: 200 };
    const [inst] = featureInstances(f, size);
    expect(inst?.origin).toEqual({ x: 0, y: 200 });
    const xs = points(inst?.shape ?? []).map((p) => Math.round(p.x * 1000) / 1000);
    expect(Math.max(...xs)).toBe(40);
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(featureCallout(f)).toBe('左沿缺口 宽100 深40 通');
  });

  it('桌沿腰型槽内端为半圆', () => {
    const f = createFeature('slot', size);
    if (f.kind !== 'slot') throw new Error();
    f.edge = 'front';
    f.params = { length: 50, width: 30 };
    f.placement.x = { from: 'left', offset: 300 };
    const [inst] = featureInstances(f, size);
    const shape = inst?.shape ?? [];
    expect(shape.filter((s) => s.k === 'A')).toHaveLength(2);
    const ys = points(shape).map((p) => p.y);
    // 两段 R15 圆弧在 y=50 相接，即半圆内端
    expect(Math.max(...ys)).toBeCloseTo(50);
    expect(ys.some((y) => Math.abs(y - 35) < 1e-9)).toBe(true);
    expect(Math.min(...ys)).toBeLessThan(0);
  });

  it('桌沿梯形槽口宽在边上、内侧宽在板内', () => {
    const f = createFeature('trapezoid', size);
    if (f.kind !== 'trapezoid') throw new Error();
    f.edge = 'front';
    f.params = { width1: 160, width2: 100, height: 60 };
    f.placement.x = { from: 'left', offset: 700 };
    const pts = points(featureInstances(f, size)[0]?.shape ?? []);
    const inner = pts.filter((p) => Math.abs(p.y - 60) < 1e-9).map((p) => p.x);
    expect(inner.sort((a, b) => a - b)).toEqual([650, 750]);
    // 两腰延伸到板外，在 y=0 处宽度正好是口宽
    const outer = pts.filter((p) => p.y < 0);
    const slope = (160 - 100) / 2 / 60;
    expect(Math.max(...outer.map((p) => p.x))).toBeCloseTo(780 + slope * 2);
  });

  it('燕尾槽按止位确定跨度，槽底线宽于槽口', () => {
    const f = createFeature('dovetail', size);
    if (f.kind !== 'dovetail') throw new Error();
    f.placement.x = { from: 'left', offset: 300 };
    f.params = {
      ...f.params,
      direction: 'y',
      stopStart: 30,
      stopEnd: 0,
      openWidth: 30,
      baseWidth: 40,
    };
    const [inst] = featureInstances(f, size);
    expect(inst?.origin).toEqual({ x: 300, y: 365 });
    const ys = points(inst?.shape ?? []).map((p) => Math.round(p.y));
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([30, 700]);
    const baseXs = (inst?.extras ?? []).flatMap((e) => points(e.path).map((p) => Math.round(p.x)));
    expect([...new Set(baseXs)].sort()).toEqual([280, 320]);
  });

  it('升降桌架左右对称，螺丝孔沿支架居中', () => {
    const f = createFeature('liftFrame', size);
    if (f.kind !== 'liftFrame') throw new Error();
    const l = liftFrameLayout(f.params, size);
    expect(l.brackets.map((b) => b.x)).toEqual([100, 1300]);
    expect(l.span).toBe(1200);
    expect([l.brackets[0].y0, l.brackets[0].y1]).toEqual([50, 650]);
    expect(l.brackets[0].holes).toEqual([110, 270, 430, 590]);
    expect(l.columnY).toBe(350);
    const [inst] = featureInstances(f, size);
    const kinds = (inst?.extras ?? []).map((e) => e.kind);
    // 支架 2×4 孔 + 横梁左右各 2 孔
    expect(kinds.filter((k) => k === 'hole')).toHaveLength(12);
    // 2 支架 + 2 立柱 + 伸缩横梁（两段外管 + 内管）
    expect(kinds.filter((k) => k === 'phantom')).toHaveLength(7);
    // 横梁孔分别从左右支架中心向内量，组内沿前后方向跨在横梁中线两侧
    expect(l.beamHoles).toEqual([
      { x: 300, ys: [335, 365] },
      { x: 1100, ys: [335, 365] },
    ]);
    expect(liftFrameIssues(f.params, size, 25, 15)).toEqual([]);
  });

  it('升降桌架尺寸不匹配时给出提示', () => {
    const f = createFeature('liftFrame', size);
    if (f.kind !== 'liftFrame') throw new Error();
    f.params.spanMax = 1100;
    const issues = liftFrameIssues(f.params, size, 25, 25);
    f.params.beamHoleOffset = 700;
    expect(liftFrameIssues(f.params, size, 25, 15)).toContain(
      '横梁左右两组螺丝孔重叠，横梁缩不到这么短',
    );
    expect(issues).toContain('支架中心距 1200 超出横梁可调范围 1000–1100');
    expect(issues.some((m) => m.includes('打穿'))).toBe(true);
  });
});

describe('边缘剖面', () => {
  it('上圆边在正面留一条切线', () => {
    expect(profileInset({ kind: 'roundTop', r: 5 }, 25)).toEqual({ top: 5, bottom: 0 });
  });

  it('45° 斜边水平跨度等于切深', () => {
    const ins = profileInset({ kind: 'bevel', angle: 45, depth: 6 }, 25);
    expect(ins.top).toBeCloseTo(6);
    const path = profilePath({ kind: 'bevel', angle: 45, depth: 6 }, 25, 50);
    expect(points(path)[2]).toEqual({ x: 0, y: 19 });
  });

  it('刀口斜面在反面', () => {
    const ins = profileInset({ kind: 'knife', angle: 45, edge: 5 }, 25);
    expect(ins.top).toBe(0);
    expect(ins.bottom).toBeCloseTo(20);
  });
});

describe('碰撞检测', () => {
  it('线段穿框与弧线展平', async () => {
    const { segHitsBox } = await import('../../src/dimension');
    const { pathSegments, circle } = await import('../../src/geometry/path');
    const box = { l: 0, r: 10, t: 0, b: 10 };
    expect(
      segHitsBox(
        [
          { x: -5, y: 5 },
          { x: 15, y: 5 },
        ],
        box,
      ),
    ).toBe(true);
    expect(
      segHitsBox(
        [
          { x: -5, y: 15 },
          { x: 15, y: 15 },
        ],
        box,
      ),
    ).toBe(false);
    expect(
      segHitsBox(
        [
          { x: 12, y: -5 },
          { x: 12, y: 15 },
        ],
        box,
      ),
    ).toBe(false);
    // 圆展平后所有点都在圆上，不会穿过圆心
    const segs = pathSegments(circle(10), 8);
    expect(segs).toHaveLength(16);
    for (const [, q] of segs) expect(Math.hypot(q.x, q.y)).toBeCloseTo(10);
    expect(segs.some((sg) => segHitsBox(sg, { l: -1, r: 1, t: -1, b: 1 }))).toBe(false);
  });
});
