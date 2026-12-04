import { describe, expect, it } from 'vitest';
import {
  createFeature,
  featureCallout,
  featureInstances,
  liftFrameIssues,
  liftFrameLayout,
  resolvePlacement,
  symmetricHoles,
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

  it('加强筋按长宽画矩形，前后方向时竖放，定位取中心', () => {
    const f = createFeature('batten', size);
    if (f.kind !== 'batten') throw new Error();
    f.placement.x = { from: 'left', offset: 300 };
    f.placement.y = { from: 'front', offset: 350 };
    f.params = { direction: 'y', length: 600, width: 40, symmetric: false };
    const [inst] = featureInstances(f, size);
    expect(inst?.origin).toEqual({ x: 300, y: 350 });
    const ps = points(inst?.shape ?? []);
    const xs = ps.map((p) => Math.round(p.x));
    const ys = ps.map((p) => Math.round(p.y));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([280, 320]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([50, 650]);
    expect(featureCallout(f)).toBe('加强筋 600×40');
  });

  it('加强筋左右对称时按板宽中线镜像出另一条，改一条两条同步', () => {
    const f = createFeature('batten', size);
    if (f.kind !== 'batten') throw new Error();
    expect(f.params.symmetric).toBe(true);
    f.placement.x = { from: 'left', offset: 300 };
    expect(featureInstances(f, size).map((i) => i.origin.x)).toEqual([300, 1100]);
    f.placement.x.offset = 250;
    f.params.length = 500;
    const insts = featureInstances(f, size);
    expect(insts.map((i) => i.origin.x)).toEqual([250, 1150]);
    expect(featureCallout(f)).toBe('2×加强筋 500×40');
  });

  it('加强筋默认前后居中，板深变化后仍居中', () => {
    const f = createFeature('batten', size);
    if (f.kind !== 'batten') throw new Error();
    expect(f.placement.y).toEqual({ from: 'center', offset: 0 });
    expect(featureInstances(f, size).map((i) => i.origin.y)).toEqual([350, 350]);
    expect(featureInstances(f, { width: 1400, depth: 800 }).map((i) => i.origin.y)).toEqual([
      400, 400,
    ]);
  });

  it('升降桌架整体居中对称，按外沿距与孔线定位（Pro/Max 默认）', () => {
    const f = createFeature('liftFrame', size);
    if (f.kind !== 'liftFrame') throw new Error();
    const l = liftFrameLayout(f.params, size);
    // 板宽 1400：外沿距取 1250，两外沿 75 / 1325，支架宽 70，孔线距外沿 15
    expect(l.span).toBe(1250);
    expect(l.brackets.map((b) => b.outer)).toEqual([75, 1325]);
    expect(l.brackets.map((b) => b.x)).toEqual([110, 1290]);
    expect(l.brackets.map((b) => b.holeX)).toEqual([90, 1310]);
    // 板深 700：支架总长 575 前后居中
    expect([l.brackets[0].y0, l.brackets[0].y1]).toEqual([62.5, 637.5]);
    // 对称孔距 116 / 283 / 543
    expect(l.brackets[0].holes).toEqual([78.5, 208.5, 292, 408, 491.5, 621.5]);
    expect(l.columnY).toBe(350);
    // 横梁孔从孔线向内 412.5，每组 2 个前后相距 75
    expect(l.beamHoles).toEqual([
      { x: 502.5, ys: [312.5, 387.5] },
      { x: 897.5, ys: [312.5, 387.5] },
    ]);
    const [inst] = featureInstances(f, size);
    const kinds = (inst?.extras ?? []).map((e) => e.kind);
    expect(kinds.filter((k) => k === 'hole')).toHaveLength(16);
    // 2 支架 + 2 立柱 + 伸缩横梁（两段外管 + 内管）
    expect(kinds.filter((k) => k === 'phantom')).toHaveLength(7);
    expect(liftFrameIssues(f.params, size, 25, 15)).toEqual([]);
  });

  it('对称孔距 0 表示中点单孔', () => {
    expect(symmetricHoles(100, [0, 40])).toEqual([80, 100, 120]);
  });

  it('升降桌架尺寸不匹配时给出提示', () => {
    const f = createFeature('liftFrame', size);
    if (f.kind !== 'liftFrame') throw new Error();
    f.params.spanMax = 1100;
    const issues = liftFrameIssues(f.params, size, 25, 25);
    expect(issues).toContain('支架外沿距 1250 超出横梁可调范围 975–1100');
    expect(issues.some((m) => m.includes('打穿'))).toBe(true);
    f.params.beamHoleOffset = 700;
    expect(liftFrameIssues(f.params, size, 25, 15)).toContain(
      '横梁左右两组螺丝孔重叠，横梁缩不到这么短',
    );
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
