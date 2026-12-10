import {
  type Box,
  collision,
  DIM_GAP,
  DIM_STEP,
  type DimSide,
  dimSegments,
  drawDim,
  drawLeader,
  formatMm,
  type LinearDim,
  type Obstacles,
  type PlacedDim,
  placeDims,
  type Segment,
  segHitsBox,
  segsCross,
  tierCount,
  type ViewFrame,
} from '../dimension';
import {
  edgeOf,
  type Feature,
  type FeatureInstance,
  featureCallout,
  featureInstances,
  liftFrameLayout,
  placementAxes,
} from '../features';
import {
  cornerSize,
  inwardNormal,
  outlinePath,
  outlineSize,
  straightEdge,
} from '../geometry/outline';
import {
  type Affine,
  apply,
  ellipse,
  IDENTITY,
  type Path,
  type Point,
  pathSegments,
  polyline,
  stadium,
  toSvgD,
  transformPath,
  translation,
} from '../geometry/path';
import { profileInset } from '../geometry/profile';
import type { Board } from '../model/document';
import type { ManualDimension, Side } from '../model/types';
import { SvgBuilder, textWidth } from '../sheet/svg';
import {
  drawnIn,
  edgeOpening,
  type PlanFace,
  type ResolvedDim,
  resolveManual,
  type SnapGeom,
  type SnapTarget,
  snapTargets,
} from './snaps';

export type { PlanFace } from './snaps';

const SIDES: Side[] = ['front', 'right', 'back', 'left'];

/** 部件自定义线条颜色：只接受 #rgb / #rrggbb，其余按黑色 */
export function colorAttr(f: Feature): string {
  const c = f.color;
  return c && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? `style="--c:${c}"` : '';
}

/** 拖到板外的尺寸离板边最远多少 */
function reachOf(dims: PlacedDim[], W: number, D: number): Record<DimSide, number> {
  const r = { above: 0, below: 0, left: 0, right: 0 };
  for (const d of dims) {
    const v = d.fixedAt;
    if (v === undefined) continue;
    if (d.axis === 'x') {
      r.above = Math.max(r.above, v - D);
      r.below = Math.max(r.below, -v);
    } else {
      r.left = Math.max(r.left, -v);
      r.right = Math.max(r.right, v - W);
    }
  }
  return r;
}

/** 视图实际边距：拖到板外的尺寸按比例撑开，再留出文字的位置 */
export function viewMargin(v: PlanView, k: number): Record<DimSide, number> {
  const m = { ...v.margin };
  for (const s of ['above', 'below', 'left', 'right'] as const) {
    if (v.reach[s] > 0) m[s] = Math.max(m[s], v.reach[s] * k + 8);
  }
  return m;
}

/** 尺寸界线作吸附线：量水平距离的尺寸界线是竖线，反之是横线；起点即被量的点 */
function extLine(p: Point, axis: 'x' | 'y'): SnapGeom {
  return { kind: 'line', a: p, b: axis === 'x' ? { x: p.x, y: p.y + 1 } : { x: p.x + 1, y: p.y } };
}

interface ManualItem {
  md: ManualDimension;
  axis: 'x' | 'y';
  p1: Point;
  p2: Point;
}

/**
 * 自定义尺寸按首尾相接连成连续尺寸：同一方向、端点重合且区间互不重叠的归为一条，
 * 画在同一道尺寸线上；跨过它们的总尺寸与之重叠，单独一层
 */
export function chainManual(items: ManualItem[]): ManualItem[][] {
  const EPS = 1e-3;
  const span = (m: ManualItem): [number, number] => {
    const a = m.axis === 'x' ? m.p1.x : m.p1.y;
    const b = m.axis === 'x' ? m.p2.x : m.p2.y;
    return [Math.min(a, b), Math.max(a, b)];
  };
  const groups: ManualItem[][] = [];
  const sorted = [...items].sort((a, b) => span(a)[0] - span(b)[0]);
  for (const m of sorted) {
    const [lo, hi] = span(m);
    // 拆出来的单独一道
    if (m.md.solo) {
      groups.push([m]);
      continue;
    }
    const g = groups.find(
      (g) =>
        !g[0]?.md.solo &&
        g[0]?.axis === m.axis &&
        g[0]?.md.near === m.md.near &&
        g.some((o) => {
          // 首尾相接，或拆走中间一段后仍属同一组
          if (m.md.group && o.md.group === m.md.group) return true;
          const [l, h] = span(o);
          return Math.abs(h - lo) < EPS || Math.abs(l - hi) < EPS;
        }) &&
        g.every((o) => {
          const [l, h] = span(o);
          return h <= lo + EPS || l >= hi - EPS;
        }),
    );
    if (g) g.push(m);
    else groups.push([m]);
  }
  return groups;
}

interface DrawnFeature {
  feature: Feature;
  /** 本视图中可见（实线）或被遮挡（虚线） */
  visible: boolean;
  /** 贯穿，需要在图上切掉板边 */
  through: boolean;
  instances: FeatureInstance[];
}

interface Callout {
  /** 标识（不含视图前缀），拖动后的位置按它存 */
  key: string;
  anchor: Point;
  text: string;
  /** 拖到的拐点位置（视图坐标），不设则自动找位置 */
  at?: Point;
  /** 引出方向：1 向右上，-1 向左上 */
  dir: 1 | -1;
}

/** 一个平面视图（正面或反面）的全部内容，坐标为视图坐标 */
export interface PlanView {
  face: PlanFace;
  title: string;
  width: number;
  depth: number;
  outline: Path;
  insetLines: Path[];
  features: DrawnFeature[];
  dims: PlacedDim[];
  callouts: Callout[];
  /** 自定义尺寸可吸附的点和线（视图坐标） */
  snaps: SnapTarget[];
  /** 本视图自定义尺寸的求解结果，按 id */
  manual: Record<string, ResolvedDim>;
  /** 视图四周需要预留的图纸空间（毫米） */
  margin: Record<DimSide, number>;
  /** 拖到板外的尺寸超出板边多少（视图坐标，实物毫米），排版时按比例加到边距上 */
  reach: Record<DimSide, number>;
}

/** 正面视图沿用板面坐标；反面视图从下往上看，左右镜像 */
function viewAffine(face: PlanFace, width: number): Affine {
  return face === 'bottom' ? { a: -1, b: 0, c: 0, d: 1, e: width, f: 0 } : IDENTITY;
}

/** 特征是否在该视图中可见 */
export function visibleIn(f: Feature, face: PlanFace): boolean {
  return f.face === 'through' || f.face === face;
}

/** 特征的尺寸是否标在该视图：贯穿特征只标在正面，桌腿标在反面 */
function dimensionedIn(f: Feature, face: PlanFace): boolean {
  if (f.kind === 'liftFrame') return face === 'bottom';
  if (f.kind === 'reference') return f.face === face || f.face === 'through';
  // 贯穿的正反面视图都标注
  return f.face === face || f.face === 'through';
}

function insetLines(doc: Board, face: PlanFace): Path[] {
  const size = outlineSize(doc);
  const t = doc.thickness;
  const pick = (side: Side) => profileInset(doc.edges[side], t)[face];
  if (doc.outline.kind !== 'rect') {
    const i = pick('front');
    if (i <= 0 || i * 2 >= Math.min(size.width, size.depth)) return [];
    const shape =
      doc.outline.kind === 'stadium'
        ? stadium(size.width - 2 * i, size.depth - 2 * i)
        : ellipse(size.width / 2 - i, size.depth / 2 - i);
    return [transformPath(shape, translation(size.width / 2, size.depth / 2))];
  }
  const out: Path[] = [];
  for (const side of SIDES) {
    const i = pick(side);
    const seg = straightEdge(doc, side);
    if (i <= 0 || !seg) continue;
    const n = inwardNormal(side);
    out.push(polyline(seg.map((p) => ({ x: p.x + n.x * i, y: p.y + n.y * i }))));
  }
  return out;
}

export function buildPlan(doc: Board, face: PlanFace): PlanView {
  const size = outlineSize(doc);
  const { width: W, depth: D } = size;
  const m = viewAffine(face, W);
  const toView = (p: Point) => apply(m, p);

  const features: DrawnFeature[] = doc.features
    .filter((f) => drawnIn(f, face) && !f.hidden)
    .map((f) => ({
      feature: f,
      visible: visibleIn(f, face),
      through: f.face === 'through',
      instances: featureInstances(f, size).map((inst) => ({
        ...inst,
        origin: toView(inst.origin),
        anchor: toView(inst.anchor),
        shape: transformPath(inst.shape, m),
        extras: inst.extras.map((e) => ({ ...e, path: transformPath(e.path, m) })),
      })),
    }));

  const dims: LinearDim[] = [];
  if (doc.outline.kind === 'circle') {
    dims.push({
      axis: 'x',
      p1: { x: 0, y: D / 2 },
      p2: { x: W, y: D / 2 },
      side: 'below',
      text: `Ø${W}`,
      key: 'outline:0',
    });
  } else {
    dims.push({
      axis: 'x',
      p1: { x: 0, y: 0 },
      p2: { x: W, y: 0 },
      side: 'below',
      key: 'outline:0',
    });
    dims.push({
      axis: 'y',
      p1: { x: W, y: 0 },
      p2: { x: W, y: D },
      side: 'right',
      key: 'outline:1',
    });
  }

  const callouts: Callout[] = [];
  const openings: Record<Side, Array<[number, number]>> = {
    front: [],
    back: [],
    left: [],
    right: [],
  };
  for (const df of features) {
    const f = df.feature;
    if (!dimensionedIn(f, face)) continue;
    const first = df.instances[0];
    if (!first) continue;
    const keyFrom = dims.length;
    const openFrom = edgeOf(f) ? openings[edgeOf(f) as Side].length : 0;
    // 尺寸标在视图左侧还是右侧：选了时取最靠该侧的一件，从该侧板边量
    const R = f.dimSide === 'right';
    const pickSide = f.dimSide
      ? df.instances.reduce(
          (b, it) => ((R ? it.origin.x > b.origin.x : it.origin.x < b.origin.x) ? it : b),
          first,
        )
      : first;
    const o = pickSide.origin;
    const axes = edgeOf(f) ? { x: false, y: false } : placementAxes(f);
    const edge = edgeOf(f);
    if (edge) {
      // 桌沿开口：收集到所在边的连续尺寸里
      const w = edgeOpening(f);
      for (const inst of df.instances) {
        const along = edge === 'front' || edge === 'back' ? inst.origin.x : inst.origin.y;
        openings[edge].push([along - w / 2, along + w / 2]);
      }
    }
    if (axes.x) {
      // 参考边：右侧定位从右边量，其余从左边量；反面视图镜像后参考边随之换边
      const refX = f.dimSide
        ? R
          ? W
          : 0
        : toView({ x: f.placement.x.from === 'right' ? W : 0, y: 0 }).x;
      dims.push({ axis: 'x', p1: { x: refX, y: D }, p2: o, side: 'above' });
    }
    if (axes.y) {
      const refY = f.placement.y.from === 'back' ? D : 0;
      dims.push({ axis: 'y', p1: { x: R ? W : 0, y: refY }, p2: o, side: R ? 'right' : 'left' });
    }
    if (f.kind === 'liftFrame') {
      const p = f.params;
      const l = liftFrameLayout(p, size);
      const vx = (x: number) => toView({ x, y: 0 }).x;
      // 反面视图左右镜像；按视图中的左右排序，左右对称，尺寸标在视图左侧那块支架上
      const sides = l.brackets
        .map((b, i) => ({ b, g: l.beamHoles[i] as (typeof l.beamHoles)[0] }))
        .sort((s1, s2) => vx(s1.b.outer) - vx(s2.b.outer));
      // 默认标在左侧支架上，可改到右侧
      const near = R ? sides[1] : sides[0];
      const far = R ? sides[0] : sides[1];
      const nearSide: DimSide = R ? 'right' : 'left';
      const farSide: DimSide = R ? 'left' : 'right';
      if (near && far) {
        const { b: nb } = near;
        const oa = vx(nb.outer);
        const ob = vx(far.b.outer);
        // 上方：板边到支架外沿、两外沿距
        dims.push({
          axis: 'x',
          p1: { x: R ? W : 0, y: D },
          p2: { x: oa, y: nb.y1 },
          side: 'above',
        });
        dims.push({
          axis: 'x',
          p1: { x: oa, y: nb.y1 },
          p2: { x: ob, y: nb.y1 },
          side: 'above',
          text: `${formatMm(l.span)}（可调 ${p.spanMin}–${p.spanMax}）`,
        });
        // 下方连续尺寸：外沿 → 孔线 → 横梁孔，左右各一段（横梁伸缩，两组间不标）
        for (const { b, g } of sides) {
          const o = vx(b.outer);
          const h = vx(b.holeX);
          dims.push({
            axis: 'x',
            p1: { x: o, y: b.y0 },
            p2: { x: h, y: b.y0 },
            side: 'below',
            chain: 'frame-below',
          });
          if (g.ys.length > 0) {
            dims.push({
              axis: 'x',
              p1: { x: h, y: b.y0 },
              p2: { x: vx(g.x), y: g.ys[0] ?? l.columnY },
              side: 'below',
              chain: 'frame-below',
            });
          }
        }
        // 左侧：前边到支架前端、支架总长、对称孔距
        const hx = vx(nb.holeX);
        dims.push({
          axis: 'y',
          p1: { x: R ? W : 0, y: 0 },
          p2: { x: hx, y: nb.y0 },
          side: nearSide,
        });
        dims.push({ axis: 'y', p1: { x: hx, y: nb.y0 }, p2: { x: hx, y: nb.y1 }, side: nearSide });
        const hs = nb.holes;
        for (let i = 0; i < Math.floor(hs.length / 2); i++) {
          const y0h = hs[i] ?? 0;
          const y1h = hs[hs.length - 1 - i] ?? 0;
          dims.push({ axis: 'y', p1: { x: hx, y: y0h }, p2: { x: hx, y: y1h }, side: nearSide });
        }
        const top = hs[hs.length - 1];
        if (top !== undefined) {
          callouts.push({
            key: `${f.id}:screw`,
            anchor: { x: vx(far.b.holeX), y: top },
            text: `${hs.length * 2}×螺丝孔`,
            dir: R ? 1 : -1,
          });
        }
        // 右侧：横梁孔前后孔距（左右两组相同，标一次）
        const g = far.g;
        const gy0 = g.ys[0];
        const gy1 = g.ys[g.ys.length - 1];
        if (gy0 !== undefined && gy1 !== undefined) {
          const gx = vx(g.x);
          if (g.ys.length > 1) {
            dims.push({
              axis: 'y',
              p1: { x: gx, y: gy0 },
              p2: { x: gx, y: gy1 },
              side: farSide,
              text:
                g.ys.length > 2
                  ? `${g.ys.length - 1}×${p.beamHolePitch}=${(g.ys.length - 1) * p.beamHolePitch}`
                  : undefined,
            });
          }
          callouts.push({
            key: `${f.id}:beam`,
            anchor: { x: gx, y: gy1 },
            text: `${g.ys.length * 2}×横梁孔`,
            dir: R ? -1 : 1,
          });
        }
      }
    }
    const a = f.array;
    // 桌沿开口的阵列已体现在连续尺寸里
    if (a && !edge) {
      const nx = Math.max(1, Math.floor(a.countX));
      const ny = Math.max(1, Math.floor(a.countY));
      if (nx > 1) {
        const last = df.instances[nx - 1];
        if (last)
          dims.push({
            axis: 'x',
            p1: o,
            p2: last.origin,
            side: 'above',
            text: `${nx - 1}×${Math.abs(a.pitchX)}=${(nx - 1) * Math.abs(a.pitchX)}`,
          });
      }
      if (ny > 1) {
        const last = df.instances[(ny - 1) * nx];
        if (last)
          dims.push({
            axis: 'y',
            p1: o,
            p2: last.origin,
            side: 'left',
            text: `${ny - 1}×${Math.abs(a.pitchY)}=${(ny - 1) * Math.abs(a.pitchY)}`,
          });
      }
    }
    const anchor = first.anchor;
    // 参考物的引出文字带上名称，一眼看出是什么东西
    const text =
      f.kind === 'reference' ? `${f.label || '参考物'} ${featureCallout(f)}` : featureCallout(f);
    callouts.push({ key: f.id, anchor, text, dir: anchor.x > W * 0.75 ? -1 : 1 });
    // 清空了这个部件的尺寸：去掉刚加的尺寸，桌沿开口也不进连续尺寸
    if (f.hideDims) {
      dims.length = keyFrom;
      if (edge) openings[edge].length = openFrom;
      continue;
    }
    // 部件自带尺寸的标识，图上删除后按它隐藏
    for (let k = keyFrom; k < dims.length; k++) {
      const d = dims[k];
      if (d) d.key = `${f.id}:${k - keyFrom}`;
    }
  }

  if (face === 'top' && doc.outline.kind === 'rect') {
    const corners: Array<{ at: Point; dir: Point }> = [
      { at: { x: 0, y: 0 }, dir: { x: 1, y: 1 } },
      { at: { x: W, y: 0 }, dir: { x: -1, y: 1 } },
      { at: { x: W, y: D }, dir: { x: -1, y: -1 } },
      { at: { x: 0, y: D }, dir: { x: 1, y: -1 } },
    ];
    doc.corners.forEach((c, i) => {
      const k = cornerSize(c, size);
      const cr = corners[i];
      if (k <= 0 || !cr) return;
      // 圆弧中点或倒角中点
      const f = c.kind === 'radius' ? 1 - Math.SQRT1_2 : 0.5;
      const anchor = { x: cr.at.x + cr.dir.x * k * f, y: cr.at.y + cr.dir.y * k * f };
      const text = c.kind === 'radius' ? `R${c.r}` : c.kind === 'chamfer' ? `C${c.c}` : '';
      callouts.push({ key: `corner:${i}`, anchor, text, dir: cr.dir.x > 0 ? -1 : 1 });
    });
  }

  // 每条边上的开口：板端 → 开口 → 间隔 → … → 板端，连成一道尺寸
  for (const side of SIDES) {
    const list = openings[side].sort((a, b) => a[0] - b[0]);
    if (list.length === 0) continue;
    const horizontal = side === 'front' || side === 'back';
    const len = horizontal ? W : D;
    const stops = [0];
    for (const [a, b] of list) stops.push(Math.max(a, 0), Math.min(b, len));
    stops.push(len);
    stops.sort((a, b) => a - b);
    if (horizontal) {
      const y = side === 'back' ? D : 0;
      const dimSide: DimSide = side === 'back' ? 'above' : 'below';
      for (let i = 0; i + 1 < stops.length; i++) {
        dims.push({
          axis: 'x',
          p1: { x: stops[i] ?? 0, y },
          p2: { x: stops[i + 1] ?? 0, y },
          side: dimSide,
          chain: `edge-${side}`,
          key: `edge-${side}:${formatMm(stops[i] ?? 0)}-${formatMm(stops[i + 1] ?? 0)}`,
        });
      }
    } else {
      // 左右边在反面视图中互换位置
      const x = side === 'left' ? toView({ x: 0, y: 0 }).x : toView({ x: W, y: 0 }).x;
      const dimSide: DimSide = x === 0 ? 'left' : 'right';
      for (let i = 0; i + 1 < stops.length; i++) {
        dims.push({
          axis: 'y',
          p1: { x, y: stops[i] ?? 0 },
          p2: { x, y: stops[i + 1] ?? 0 },
          side: dimSide,
          chain: `edge-${side}`,
          key: `edge-${side}:${formatMm(stops[i] ?? 0)}-${formatMm(stops[i + 1] ?? 0)}`,
        });
      }
    }
  }

  // 图上删除过的自带尺寸不再画；标识带上视图，正反面分开删
  const hidden = new Set(doc.hiddenDims ?? []);
  const solo = new Set(doc.dimSolo ?? []);
  // 自带尺寸贴着对象画：单道的设置优先，其次部件“尺寸贴着部件画”
  const byId = new Map(doc.features.map((f) => [f.id, f]));
  const nearOf = (key: string): 'a' | 'b' | 'auto' | null => {
    const own = doc.dimNear?.[key];
    if (own) return own === 'out' ? null : own;
    const id = key.slice(key.indexOf('/') + 1).split(':')[0] ?? '';
    return byId.get(id)?.dimNear ? 'auto' : null;
  };
  const placeNear = (d: LinearDim, n: 'a' | 'b' | 'auto' | null) => {
    if (!n) return;
    const perp = d.axis === 'x' ? 'y' : 'x';
    const lim = d.axis === 'x' ? D : W;
    // 基准取部件上的点；量起的板边点挪到同一高度，尺寸界线不必横穿整块板
    const ref = d.p2[perp];
    const onEdge = (v: number) => Math.abs(v) < 1e-6 || Math.abs(v - lim) < 1e-6;
    if (onEdge(d.p1[perp]) && !onEdge(ref)) d.p1 = { ...d.p1, [perp]: ref };
    const toward = ref > lim / 2 ? 'low' : 'high';
    const side: DimSide =
      d.axis === 'x'
        ? n === 'a' || (n === 'auto' && toward === 'high')
          ? 'above'
          : 'below'
        : n === 'a' || (n === 'auto' && toward === 'low')
          ? 'left'
          : 'right';
    d.near = true;
    d.side = side;
    d.nearRef = ref;
  };
  // 自带尺寸的两条尺寸界线可作自定义尺寸的端点（板面坐标；删掉的也留着，引用它的不散）
  const dimTargets: SnapTarget[] = [];
  for (let i = dims.length - 1; i >= 0; i--) {
    const d = dims[i];
    if (!d?.key) continue;
    d.key = `${face}/${d.key}`;
    [d.p1, d.p2].forEach((p, j) => {
      dimTargets.push({ key: `ad:${d.key}:${j + 1}`, geom: extLine(toView(p), d.axis) });
    });
    if (hidden.has(d.key)) {
      dims.splice(i, 1);
      continue;
    }
    // 从连续尺寸里拆出来的单独排
    if (solo.has(d.key)) d.chain = undefined;
    const at = doc.dimAt?.[d.key];
    if (at !== undefined) d.fixedAt = at;
    else placeNear(d, nearOf(d.key));
  }

  // 用户添加的尺寸：按引用找回对象上的点或线
  const targets = snapTargets(doc, face);
  const targetGeom = new Map([...targets, ...dimTargets].map((t) => [t.key, t.geom]));
  // 依次求出，后加的尺寸可以接在先加的尺寸界线上
  const resolvedManual: Record<string, ResolvedDim> = {};
  // 量到隐藏部件（或量到这类尺寸上）的自定义尺寸一起隐藏
  const hiddenIds = doc.features.filter((f) => f.hidden).map((f) => f.id);
  const hiddenMd = new Set<string>();
  const refHidden = (key: string | undefined) =>
    !!key &&
    (hiddenIds.some((id) => key.startsWith(`f:${id}:`) || key.startsWith(`ad:${face}/${id}:`)) ||
      (key.startsWith('md:') && hiddenMd.has(key.slice(3, key.lastIndexOf(':')))));
  const manual = (doc.dimensions ?? [])
    .filter((md) => md.view === face)
    .filter((md) => {
      if (refHidden(md.a?.key) || refHidden(md.b?.key)) {
        hiddenMd.add(md.id);
        return false;
      }
      return true;
    })
    .map((md) => {
      const r = resolveManual(md, targetGeom);
      resolvedManual[md.id] = r;
      targetGeom.set(`md:${md.id}:a`, extLine(r.p1, r.axis));
      targetGeom.set(`md:${md.id}:b`, extLine(r.p2, r.axis));
      return { md, axis: r.axis, p1: toView(r.p1), p2: toView(r.p2) };
    });
  const autoDims = dims.length;
  const chains: Array<{ axis: 'x' | 'y'; side: DimSide; ends: number[] }> = [];
  for (const g of chainManual(manual)) {
    // 一条连续尺寸共用一侧，按整条的位置定
    const first = g[0];
    if (!first) continue;
    const mid = (k: 'x' | 'y') => g.reduce((s, m) => s + m.p1[k] + m.p2[k], 0) / (2 * g.length);
    const nearSide = first.md.near;
    const side: DimSide = nearSide
      ? first.axis === 'x'
        ? nearSide === 'a'
          ? 'above'
          : 'below'
        : nearSide === 'a'
          ? 'left'
          : 'right'
      : first.axis === 'x'
        ? mid('y') >= D / 2
          ? 'above'
          : 'below'
        : mid('x') <= W / 2
          ? 'left'
          : 'right';
    // 贴着画的一串对齐到最靠外的点
    const perp = first.axis === 'x' ? 'y' : 'x';
    const vals = g.flatMap((m) => [m.p1[perp], m.p2[perp]]);
    const nearRef = nearSide
      ? side === 'above' || side === 'right'
        ? Math.max(...vals)
        : Math.min(...vals)
      : undefined;
    const fixedAt = first.md.at;
    for (const m of g) {
      dims.push({
        fixedAt,
        nearRef,
        axis: m.axis,
        p1: m.p1,
        p2: m.p2,
        side,
        text: m.md.text || undefined,
        chain: `manual-${first.md.id}`,
        manualId: m.md.id,
        near: !!nearSide,
      });
    }
    if (nearSide) continue;
    const ends = g.flatMap((m) => [m.p1[first.axis], m.p2[first.axis]]);
    chains.push({ axis: first.axis, side, ends });
  }
  // 自动尺寸两端都落在同侧一串自定义尺寸的端点上时，可由那串尺寸读出，不再重复标；
  // 覆盖整串的总尺寸照常保留
  const onEnd = (ends: number[], v: number) => ends.some((e) => Math.abs(e - v) < 1e-3);
  for (let i = autoDims - 1; i >= 0; i--) {
    const a = dims[i];
    if (!a) continue;
    const lo = Math.min(a.p1[a.axis], a.p2[a.axis]);
    const hi = Math.max(a.p1[a.axis], a.p2[a.axis]);
    const covered = chains.some((c) => {
      if (c.axis !== a.axis || c.side !== a.side) return false;
      const total = lo <= Math.min(...c.ends) + 1e-3 && hi >= Math.max(...c.ends) - 1e-3;
      return !total && onEnd(c.ends, lo) && onEnd(c.ends, hi);
    });
    if (covered) dims.splice(i, 1);
  }
  // 吸附目标换到视图坐标
  const snapsView: SnapTarget[] = targets
    .filter((t) => !hiddenIds.some((id) => t.key.startsWith(`f:${id}:`)))
    .map((t) => ({
      key: t.key,
      geom:
        t.geom.kind === 'point'
          ? { kind: 'point', p: toView(t.geom.p) }
          : { kind: 'line', a: toView(t.geom.a), b: toView(t.geom.b) },
    }));

  // 拖动过的引出文字放回原处
  for (const c of callouts) {
    const at = doc.calloutAt?.[`${face}/${c.key}`];
    if (at) c.at = at;
  }

  const placed = placeDims(dims);
  const reach = reachOf(placed, W, D);
  for (const c of callouts) {
    if (!c.at) continue;
    reach.above = Math.max(reach.above, c.at.y - D);
    reach.below = Math.max(reach.below, -c.at.y);
    reach.left = Math.max(reach.left, -c.at.x);
    reach.right = Math.max(reach.right, c.at.x - W);
  }
  const band = (side: DimSide) => {
    const n = tierCount(placed, side);
    return n > 0 ? DIM_GAP + (n - 1) * DIM_STEP + 4 : 4;
  };
  const calloutPad = callouts.length > 0 ? 10 : 0;
  return {
    face,
    title: face === 'top' ? '正面' : '反面（仰视）',
    width: W,
    depth: D,
    outline: transformPath(outlinePath(doc), m),
    insetLines: insetLines(doc, face).map((p) => transformPath(p, m)),
    features,
    dims: placed,
    snaps: snapsView,
    manual: resolvedManual,
    callouts,
    reach,
    margin: {
      above: Math.max(band('above'), calloutPad),
      below: band('below') + 9,
      left: Math.max(band('left'), calloutPad),
      right: Math.max(band('right'), calloutPad),
    },
  };
}

/** 把视图画到图纸上：frame 给出视图原点位置与比例 */
/** 画一个视图，返回图上尺寸界线的吸附目标（图纸坐标） */
export function drawPlan(svg: SvgBuilder, view: PlanView, frame: ViewFrame): SnapTarget[] {
  const extSnaps: SnapTarget[] = [];
  const margin = viewMargin(view, frame.k);
  const paper: Affine = { a: frame.k, b: 0, c: 0, d: -frame.k, e: frame.ox, f: frame.oy };
  const d = (p: Path) => toSvgD(transformPath(p, paper));
  const u = frame.u ?? 1;
  const clipId = `clip-${view.face}`;
  const outlineD = d(view.outline);
  svg.raw(`<clipPath id="${clipId}"><path d="${outlineD}"/></clipPath>`);

  for (const p of view.insetLines) svg.path(d(p), 't');
  svg.path(outlineD, 'o');

  // 贯穿的桌沿槽：用白色填充切断板边
  for (const df of view.features) {
    if (df.through && edgeOf(df.feature)) {
      for (const inst of df.instances) svg.path(d(inst.shape), 'cut');
    }
  }

  const inner = new SvgBuilder();
  for (const df of view.features) {
    const f = df.feature;
    // 参考物另画，不裁到板内：伸出板边也要看得到
    if (f.kind === 'reference') continue;
    const cls = df.visible ? 'f' : 'h';
    const fg = new SvgBuilder();
    for (const inst of df.instances) {
      fg.path(d(inst.shape), cls);
      for (const e of inst.extras) {
        if (e.kind === 'countersink' && f.kind === 'hole') {
          const csSide = f.params.countersink?.side ?? 'top';
          fg.path(d(e.path), csSide === view.face ? 'f' : 'h');
        } else if (e.kind === 'phantom') {
          fg.path(d(e.path), 'p');
        } else if (e.kind === 'thin') {
          fg.path(d(e.path), 't');
        } else if (e.kind === 'hole') {
          fg.path(d(e.path), cls);
        }
      }
    }
    inner.group(fg, colorAttr(f));
  }
  svg.group(inner, `clip-path="url(#${clipId})"`);

  // 参考物：双点划线画出占地范围
  for (const df of view.features) {
    if (df.feature.kind !== 'reference') continue;
    const rg = new SvgBuilder();
    for (const inst of df.instances) rg.path(d(inst.shape), 'p');
    svg.group(rg, colorAttr(df.feature));
  }

  // 圆孔中心线
  for (const df of view.features) {
    if (df.feature.kind !== 'hole') continue;
    const r = (df.feature.params.diameter / 2) * frame.k + 1.5 * u;
    const cg = new SvgBuilder();
    for (const inst of df.instances) {
      const c = { x: frame.ox + inst.origin.x * frame.k, y: frame.oy - inst.origin.y * frame.k };
      cg.line(c.x - r, c.y, c.x + r, c.y, 'c');
      cg.line(c.x, c.y - r, c.x, c.y + r, 'c');
    }
    svg.group(cg, colorAttr(df.feature));
  }

  // 已占用区域：板外形、特征轮廓、尺寸线与尺寸界线、已放置的文字
  const obs: Obstacles = { boxes: [], segs: [] };
  const addPath = (p: Path) => {
    for (const sg of pathSegments(transformPath(p, paper))) obs.segs.push(sg);
  };
  addPath(view.outline);
  for (const p of view.insetLines) addPath(p);
  for (const df of view.features) {
    for (const inst of df.instances) {
      addPath(inst.shape);
      for (const e of inst.extras) addPath(e.path);
    }
  }
  const dimSegs = view.dims.map((dim) => dimSegments(frame, dim));
  for (const ss of dimSegs) obs.segs.push(...ss);
  view.dims.forEach((dim, i) => {
    // 自身的尺寸线不算障碍
    const own = new Set(dimSegs[i]);
    const rest = { boxes: obs.boxes, segs: obs.segs.filter((sg) => !own.has(sg)) };
    // 尺寸界线可作新尺寸的端点
    const ref = dim.manualId ? `md:${dim.manualId}:` : dim.key ? `ad:${dim.key}:` : null;
    if (ref) {
      const ss = dimSegs[i] ?? [];
      [ss[0], ss[1]].forEach((sg, j) => {
        if (sg) {
          const tag = dim.manualId ? (j === 0 ? 'a' : 'b') : String(j + 1);
          extSnaps.push({ key: `${ref}${tag}`, geom: { kind: 'line', a: sg[0], b: sg[1] } });
        }
      });
    }
    const manualId = dim.manualId ?? (dim.key ? `auto:${dim.key}` : undefined);
    if (!manualId) {
      obs.boxes.push(drawDim(svg, frame, dim, rest));
      return;
    }
    // 尺寸包一层，加上看不见的点选区域，图上点它可选中、删除
    const g = new SvgBuilder();
    const q = drawDim(g, frame, dim, rest);
    for (const [a, b] of dimSegs[i] ?? []) g.line(a.x, a.y, b.x, b.y, 'hit');
    g.rect(q.l, q.t, q.r - q.l, q.b - q.t, 'hit');
    // 连成一串的整串一起选中、移动、删除
    const chain = dim.chain ? ` data-chain="${view.face}|${dim.chain}"` : '';
    svg.group(
      g,
      `class="md" data-dim="${manualId}" data-axis="${dim.axis}" data-face="${view.face}"${chain}`,
    );
    obs.boxes.push(q);
  });
  // 引出文字只能放在本视图预留的范围内
  const bounds: Box = {
    l: frame.ox - margin.left,
    r: frame.ox + view.width * frame.k + margin.right,
    t: frame.oy - view.depth * frame.k - margin.above,
    b: frame.oy + margin.below - 8,
  };
  const inside = (q: Box) =>
    q.l >= bounds.l && q.r <= bounds.r && q.t >= bounds.t && q.b <= bounds.b;
  const leaderHits = (sg: Segment) => obs.boxes.some((b) => segHitsBox(sg, b));

  // 候选拐点：横向、竖向距离由近及远组合，四个斜向
  const offsets: Array<[number, number]> = [];
  for (const hx of [4, 7, 11, 16, 22, 30]) {
    for (const vy of [4, 6, 9, 12, 16, 21, 27, 34]) offsets.push([hx * u, vy * u]);
  }
  offsets.sort((p, q) => p[0] + p[1] - (q[0] + q[1]));

  for (const c of view.callouts) {
    const a = { x: frame.ox + c.anchor.x * frame.k, y: frame.oy - c.anchor.y * frame.k };
    const w = textWidth(c.text, 3 * u) + u;
    const boxAt = (e: Point, dx: number): Box => {
      const x2 = e.x + dx * w;
      return {
        l: Math.min(e.x, x2) - 0.3 * u,
        r: Math.max(e.x, x2) + 0.3 * u,
        t: e.y - 3.8 * u,
        b: e.y - 0.2 * u,
      };
    };
    // 拖动过的放在拖到的位置，文字朝离开引出点的方向
    const fixed = c.at && { x: frame.ox + c.at.x * frame.k, y: frame.oy - c.at.y * frame.k };
    // 找既不压字压线、引出线又不穿过文字、且不出界的位置；找不到时取冲突最少的
    let best: { elbow: Point; dx: number; n: number } | null = fixed
      ? { elbow: fixed, dx: fixed.x >= a.x ? 1 : -1, n: 0 }
      : null;
    search: for (const [hx, vy] of fixed ? [] : offsets) {
      for (const [dx, dy] of [
        [c.dir, -1],
        [-c.dir, -1],
        [c.dir, 1],
        [-c.dir, 1],
      ] as const) {
        const elbow = { x: a.x + dx * hx, y: a.y + dy * vy };
        const q = boxAt(elbow, dx);
        if (!inside(q)) continue;
        const end = { x: elbow.x + dx * w, y: elbow.y };
        // 引出斜线每穿过一条线记 1，尽量少穿线
        const crossings = obs.segs.filter((sg) => segsCross([a, elbow], sg)).length;
        const n =
          collision(q, obs, u) +
          crossings +
          (leaderHits([a, elbow]) ? 5 : 0) +
          (leaderHits([elbow, end]) ? 5 : 0);
        if (!best || n < best.n) best = { elbow, dx, n };
        if (n === 0) break search;
      }
    }
    const chosen = best ?? { elbow: { x: a.x + c.dir * 5 * u, y: a.y - 5 * u }, dx: c.dir };
    const q = boxAt(chosen.elbow, chosen.dx);
    obs.boxes.push(q);
    const end = { x: chosen.elbow.x + chosen.dx * w, y: chosen.elbow.y };
    obs.segs.push([a, chosen.elbow], [chosen.elbow, end]);
    // 包一层加上点选区域，图上可拖动
    const g = new SvgBuilder();
    drawLeader(g, a, chosen.elbow, c.text, w, u);
    g.rect(q.l, q.t, q.r - q.l, q.b - q.t, 'hit');
    g.line(chosen.elbow.x, chosen.elbow.y, end.x, end.y, 'hit');
    svg.group(
      g,
      `class="co" data-callout="${view.face}/${c.key}" data-face="${view.face}" data-ex="${chosen.elbow.x}" data-ey="${chosen.elbow.y}"`,
    );
  }

  const bottom = frame.oy + margin.below - 3;
  svg.text(frame.ox + (view.width * frame.k) / 2, bottom, view.title, 'tl', 'middle');
  return extSnaps;
}
