import { edgeOf, type Feature, featureInstances } from '../features';
import { outlinePath, outlineSize } from '../geometry/outline';
import type { Path, Point } from '../geometry/path';
import type { Board } from '../model/document';
import type { ManualDimension } from '../model/types';

export type PlanFace = 'top' | 'bottom';

/** 特征是否画在该视图：升降桌架、加强筋装在板底，只画在反面视图；参考物只画在所在面 */
export function drawnIn(f: Feature, face: PlanFace): boolean {
  if (f.kind === 'reference') return f.face === face || f.face === 'through';
  return (f.kind !== 'liftFrame' && f.kind !== 'batten') || face === 'bottom';
}

/** 桌沿开口在板边处的宽度 */
export function edgeOpening(f: Feature): number {
  if (f.kind === 'slot' || f.kind === 'rectCut') return f.params.width;
  if (f.kind === 'trapezoid') return f.params.width1;
  return 0;
}

/** 可吸附的几何：点，或水平 / 竖直的线段（板面坐标） */
export type SnapGeom = { kind: 'point'; p: Point } | { kind: 'line'; a: Point; b: Point };

/** key 标明来自哪个对象的哪个点或哪条线，对象移动后按 key 找回新位置 */
export interface SnapTarget {
  key: string;
  geom: SnapGeom;
}

const EPS = 1e-6;

function pathTargets(path: Path, prefix: string, out: SnapTarget[]) {
  let prev: Point | null = null;
  let start: Point | null = null;
  path.forEach((s, i) => {
    if (s.k === 'Z') {
      if (prev && start) addLine(prev, start, `${prefix}l${i}`, out);
      prev = start;
      return;
    }
    out.push({ key: `${prefix}p${i}`, geom: { kind: 'point', p: s.p } });
    if (s.k === 'M') start = s.p;
    else if (s.k === 'L' && prev) addLine(prev, s.p, `${prefix}l${i}`, out);
    prev = s.p;
  });
}

/** 只收水平或竖直的线：尺寸只标水平、竖直距离 */
function addLine(a: Point, b: Point, key: string, out: SnapTarget[]) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < EPS) return;
  if (Math.abs(a.x - b.x) < EPS || Math.abs(a.y - b.y) < EPS) {
    out.push({ key, geom: { kind: 'line', a, b } });
  }
}

function center(path: Path): Point {
  const ps = path.flatMap((s) => (s.k === 'Z' ? [] : [s.p]));
  const xs = ps.map((p) => p.x);
  const ys = ps.map((p) => p.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

/** 某个视图中可吸附的点和线（板面坐标） */
export function snapTargets(doc: Board, face: PlanFace): SnapTarget[] {
  const size = outlineSize(doc);
  const out: SnapTarget[] = [];
  pathTargets(outlinePath(doc), 'o:', out);
  for (const f of doc.features) {
    if (!drawnIn(f, face)) continue;
    const edge = edgeOf(f);
    const half = edgeOpening(f) / 2;
    featureInstances(f, size).forEach((inst, i) => {
      const pre = `f:${f.id}:${i}:`;
      pathTargets(inst.shape, pre, out);
      if (f.kind === 'hole') out.push({ key: `${pre}c`, geom: { kind: 'point', p: inst.origin } });
      // 桌沿开口在板边上的两个角点（轮廓本身伸出板边一点，端点不在板上）
      if (edge) {
        const o = inst.origin;
        const along = edge === 'front' || edge === 'back';
        [-1, 1].forEach((s, j) => {
          const p = along ? { x: o.x + s * half, y: o.y } : { x: o.x, y: o.y + s * half };
          out.push({ key: `${pre}e${j}`, geom: { kind: 'point', p } });
        });
      }
      inst.extras.forEach((e, j) => {
        if (e.kind === 'hole' || e.kind === 'countersink') {
          out.push({ key: `${pre}x${j}c`, geom: { kind: 'point', p: center(e.path) } });
        } else if (e.kind === 'phantom') {
          pathTargets(e.path, `${pre}x${j}`, out);
        }
      });
    });
  }
  // 点只留板范围内的
  const { width: W, depth: D } = size;
  return out.filter(
    (t) =>
      t.geom.kind === 'line' ||
      (t.geom.p.x > -0.01 && t.geom.p.x < W + 0.01 && t.geom.p.y > -0.01 && t.geom.p.y < D + 0.01),
  );
}

export interface ResolvedDim {
  /** 两端在板面坐标中的位置 */
  p1: Point;
  p2: Point;
  axis: 'x' | 'y';
  /** 端点有线时方向由线决定，不能改 */
  axisLocked: boolean;
  /** 引用的对象已不存在，留在原位 */
  detached: boolean;
}

function lineAxis(g: SnapGeom): 'x' | 'y' | null {
  if (g.kind !== 'line') return null;
  // 竖线之间量水平距离，横线之间量竖直距离
  return Math.abs(g.a.x - g.b.x) < EPS ? 'x' : 'y';
}

/**
 * 求自定义尺寸当前的两端：按引用找回对象上的点或线，对象移动后尺寸跟着走；
 * 找不到（对象已删除）时用添加时记下的位置
 */
export function resolveManual(md: ManualDimension, targets: Map<string, SnapGeom>): ResolvedDim {
  const ga = md.a ? targets.get(md.a.key) : undefined;
  const gb = md.b ? targets.get(md.b.key) : undefined;
  const at = (g: SnapGeom | undefined, t: number | undefined, fallback: Point): Point => {
    if (!g) return fallback;
    if (g.kind === 'point') return g.p;
    const k = t ?? 0.5;
    return { x: g.a.x + (g.b.x - g.a.x) * k, y: g.a.y + (g.b.y - g.a.y) * k };
  };
  const p1 = at(ga, md.a?.t, md.from);
  const p2 = at(gb, md.b?.t, md.to);
  const la = ga ? lineAxis(ga) : null;
  const lb = gb ? lineAxis(gb) : null;
  const locked = la ?? lb;
  const dominant = Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y) ? 'x' : 'y';
  const axis = locked && (!la || !lb || la === lb) ? locked : (md.axis ?? dominant);
  return {
    p1,
    p2,
    axis,
    axisLocked: !!locked && (!la || !lb || la === lb),
    detached: (!!md.a && !ga) || (!!md.b && !gb),
  };
}

export function targetMap(doc: Board, face: PlanFace): Map<string, SnapGeom> {
  return new Map(snapTargets(doc, face).map((t) => [t.key, t.geom]));
}

export function manualValue(r: ResolvedDim): number {
  return r.axis === 'x' ? Math.abs(r.p2.x - r.p1.x) : Math.abs(r.p2.y - r.p1.y);
}
