import { FEATURE_LABEL, type Feature, featureInstances } from '../features';
import { outlinePath, outlineSize } from '../geometry/outline';
import { type Path, type Point, pathSegments } from '../geometry/path';
import type { Board } from '../model/document';

type Seg = [Point, Point];
const EPS = 1e-6;

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** 两条线段真正相交（只碰到端点、共线贴边不算） */
function crosses([a, b]: Seg, [c, d]: Seg): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < -EPS && d3 * d4 < -EPS;
}

function distToSeg(p: Point, [a, b]: Seg): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < EPS ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** 点在封闭轮廓内（奇偶规则）；落在边上算不在内 */
function inside(p: Point, segs: Seg[]): boolean {
  if (segs.some((s) => distToSeg(p, s) < 0.01)) return false;
  let c = false;
  for (const [a, b] of segs) {
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** 两个封闭轮廓有没有重叠部分（只贴边不算） */
export function overlaps(a: Seg[], b: Seg[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  for (const s of a) for (const t of b) if (crosses(s, t)) return true;
  // 一个整个在另一个里面：取各边中点判断，避开恰好落在对方边上的顶点
  const mids = (ss: Seg[]) => ss.map(([p, q]) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }));
  return mids(a).some((p) => inside(p, b)) || mids(b).some((p) => inside(p, a));
}

/** 部件实际占的轮廓：本体加上桌架支架、立柱、螺丝孔等附加线 */
function footprints(f: Feature, doc: Board): Seg[][] {
  const out: Seg[][] = [];
  for (const inst of featureInstances(f, outlineSize(doc))) {
    const paths: Path[] = [inst.shape];
    for (const e of inst.extras) if (e.kind !== 'thin') paths.push(e.path);
    for (const p of paths) {
      const segs = pathSegments(p, 16);
      if (segs.length > 0) out.push(segs);
    }
  }
  return out;
}

/** 两个部件是否在同一面上可能碰到：贯穿的两面都算 */
function sameFace(a: Feature, b: Feature): boolean {
  return a.face === 'through' || b.face === 'through' || a.face === b.face;
}

/**
 * 参考物与板上其他东西的关系：超出板边、与哪些部件重叠。
 * 返回给人看的提示；没有问题时为空。
 */
export function referenceIssues(doc: Board, f: Feature): string[] {
  if (f.kind !== 'reference') return [];
  const mine = footprints(f, doc);
  if (mine.length === 0) return [];
  const out: string[] = [];
  const edge = pathSegments(outlinePath(doc), 16);
  const over = mine.some(
    (segs) =>
      segs.some(
        ([p]) => !inside(p, edge) && Math.min(...edge.map((s) => distToSeg(p, s))) > 0.01,
      ) || segs.some((s) => edge.some((t) => crosses(s, t))),
  );
  if (over) out.push('超出板边');
  // 同名的合成一条，写明几个
  const hits = new Map<string, number>();
  for (const g of doc.features) {
    if (g.id === f.id || !sameFace(f, g)) continue;
    const theirs = footprints(g, doc);
    if (mine.some((a) => theirs.some((b) => overlaps(a, b)))) {
      const k = `「${g.label || FEATURE_LABEL[g.kind]}」重叠${g.hidden ? '（已隐藏）' : ''}`;
      hits.set(k, (hits.get(k) ?? 0) + 1);
    }
  }
  for (const [k, n] of hits) out.push(n > 1 ? `与 ${n} 个${k}` : `与${k}`);
  return out;
}
