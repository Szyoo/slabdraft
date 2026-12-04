import { describe, expect, it } from 'vitest';
import {
  createFeature,
  featureCallout,
  featureInstances,
  resolvePlacement,
} from '../../src/features';
import { outlinePath, straightEdge } from '../../src/geometry/outline';
import { type Path, toSvgD, transformPath } from '../../src/geometry/path';
import { profileInset, profilePath } from '../../src/geometry/profile';
import { createDocument } from '../../src/model/document';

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
    const doc = createDocument();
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
    const doc = createDocument();
    doc.corners = [
      { kind: 'radius', r: 9999 },
      { kind: 'square' },
      { kind: 'square' },
      { kind: 'square' },
    ];
    expect(outlinePath(doc)[0]).toEqual({ k: 'M', p: { x: 350, y: 0 } });
  });

  it('圆形没有直边', () => {
    const doc = createDocument();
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

  it('缺口贴在所在边上并朝板内切入', () => {
    const f = createFeature('notch', size);
    if (f.kind !== 'notch') throw new Error();
    f.params = { side: 'left', width: 100, depth: 40, cornerRadius: 0 };
    f.placement.y = { from: 'front', offset: 200 };
    const [inst] = featureInstances(f, size);
    expect(inst?.origin).toEqual({ x: 0, y: 200 });
    const xs = points(inst?.shape ?? []).map((p) => Math.round(p.x * 1000) / 1000);
    expect(Math.max(...xs)).toBe(40);
    expect(Math.min(...xs)).toBeLessThan(0);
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
