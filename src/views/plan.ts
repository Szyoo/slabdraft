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

export type PlanFace = 'top' | 'bottom';

const SIDES: Side[] = ['front', 'right', 'back', 'left'];

interface DrawnFeature {
  feature: Feature;
  /** 本视图中可见（实线）或被遮挡（虚线） */
  visible: boolean;
  /** 贯穿，需要在图上切掉板边 */
  through: boolean;
  instances: FeatureInstance[];
}

interface Callout {
  anchor: Point;
  text: string;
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
  /** 自定义尺寸可吸附的点（视图坐标） */
  snaps: Point[];
  /** 视图四周需要预留的图纸空间（毫米） */
  margin: Record<DimSide, number>;
}

/** 自定义尺寸的方向：未指定时取两点相差较大的方向 */
export function manualAxis(md: ManualDimension): 'x' | 'y' {
  if (md.axis) return md.axis;
  return Math.abs(md.to.x - md.from.x) >= Math.abs(md.to.y - md.from.y) ? 'x' : 'y';
}

/** 桌沿开口在板边处的宽度 */
function edgeOpening(f: Feature): number {
  if (f.kind === 'slot' || f.kind === 'rectCut') return f.params.width;
  if (f.kind === 'trapezoid') return f.params.width1;
  return 0;
}

/** 正面视图沿用板面坐标；反面视图从下往上看，左右镜像 */
function viewAffine(face: PlanFace, width: number): Affine {
  return face === 'bottom' ? { a: -1, b: 0, c: 0, d: 1, e: width, f: 0 } : IDENTITY;
}

/** 特征是否在该视图中可见 */
export function visibleIn(f: Feature, face: PlanFace): boolean {
  return f.face === 'through' || f.face === face;
}

/** 特征是否画在该视图：升降桌架、加强筋装在板底，只画在反面视图 */
function drawnIn(f: Feature, face: PlanFace): boolean {
  return (f.kind !== 'liftFrame' && f.kind !== 'batten') || face === 'bottom';
}

/** 特征的尺寸是否标在该视图：贯穿特征只标在正面，桌腿标在反面 */
function dimensionedIn(f: Feature, face: PlanFace): boolean {
  if (f.kind === 'liftFrame') return face === 'bottom';
  return f.face === face || (f.face === 'through' && face === 'top');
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
    .filter((f) => drawnIn(f, face))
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
    });
  } else {
    dims.push({ axis: 'x', p1: { x: 0, y: 0 }, p2: { x: W, y: 0 }, side: 'below' });
    dims.push({ axis: 'y', p1: { x: W, y: 0 }, p2: { x: W, y: D }, side: 'right' });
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
    const o = first.origin;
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
      const refX = toView({ x: f.placement.x.from === 'right' ? W : 0, y: 0 }).x;
      dims.push({ axis: 'x', p1: { x: refX, y: D }, p2: o, side: 'above' });
    }
    if (axes.y) {
      const refY = f.placement.y.from === 'back' ? D : 0;
      dims.push({ axis: 'y', p1: { x: 0, y: refY }, p2: o, side: 'left' });
    }
    if (f.kind === 'liftFrame') {
      const p = f.params;
      const l = liftFrameLayout(p, size);
      const [lb, rb] = l.brackets;
      // 反面视图镜像后，左支架在右侧；从视图左边量到近侧支架中心
      const xs = [lb.x, rb.x].map((x) => toView({ x, y: 0 }).x).sort((a, b) => a - b);
      const xa = xs[0] ?? 0;
      const xb = xs[1] ?? 0;
      dims.push({ axis: 'x', p1: { x: 0, y: D }, p2: { x: xa, y: lb.y1 }, side: 'above' });
      dims.push({
        axis: 'x',
        p1: { x: xa, y: lb.y1 },
        p2: { x: xb, y: lb.y1 },
        side: 'above',
        text: `${formatMm(l.span)}（可调 ${p.spanMin}–${p.spanMax}）`,
      });
      const bx = xa;
      dims.push({ axis: 'y', p1: { x: 0, y: 0 }, p2: { x: bx, y: lb.y0 }, side: 'left' });
      dims.push({ axis: 'y', p1: { x: bx, y: lb.y0 }, p2: { x: bx, y: lb.y1 }, side: 'left' });
      dims.push({ axis: 'y', p1: { x: 0, y: 0 }, p2: { x: bx, y: l.columnY }, side: 'left' });
      const h0 = lb.holes[0];
      const h1 = lb.holes[lb.holes.length - 1];
      if (h0 !== undefined && h1 !== undefined) {
        dims.push({ axis: 'y', p1: { x: 0, y: 0 }, p2: { x: bx, y: h0 }, side: 'left' });
        if (lb.holes.length > 1) {
          dims.push({
            axis: 'y',
            p1: { x: bx, y: h0 },
            p2: { x: bx, y: h1 },
            side: 'left',
            text: `${lb.holes.length - 1}×${p.holePitch}=${(lb.holes.length - 1) * p.holePitch}`,
          });
        }
        const n = lb.holes.length * 2;
        callouts.push({
          anchor: { x: xb, y: h1 },
          text: `${n}×Ø${p.holeDiameter} 深${f.depth ?? 0} 螺丝孔`,
          dir: -1,
        });
      }
      // 横梁螺丝孔：左右两组各自从本侧支架中心量（横梁伸缩，两组间距不固定）
      let beamAnchor: Point | null = null;
      for (const [g, bx] of [
        [l.beamHoles[0], lb.x],
        [l.beamHoles[1], rb.x],
      ] as const) {
        if (g.ys.length === 0) continue;
        const vb = toView({ x: bx, y: 0 }).x;
        const vx = toView({ x: g.x, y: 0 }).x;
        const y0h = g.ys[0] ?? l.columnY;
        const y1h = g.ys[g.ys.length - 1] ?? l.columnY;
        dims.push({
          axis: 'x',
          p1: { x: vb, y: lb.y0 },
          p2: { x: vx, y: y0h },
          side: 'below',
          chain: 'beam-holes',
        });
        if (!beamAnchor || vx > beamAnchor.x) beamAnchor = { x: vx, y: y1h };
      }
      // 每组前后孔距与到前边距离（两组相同，只标一次）
      const g0 = l.beamHoles[0];
      const gy0 = g0.ys[0];
      const gy1 = g0.ys[g0.ys.length - 1];
      if (gy0 !== undefined && gy1 !== undefined) {
        const vx = Math.max(...l.beamHoles.map((g) => toView({ x: g.x, y: 0 }).x));
        dims.push({ axis: 'y', p1: { x: W, y: 0 }, p2: { x: vx, y: gy0 }, side: 'right' });
        if (g0.ys.length > 1) {
          dims.push({
            axis: 'y',
            p1: { x: vx, y: gy0 },
            p2: { x: vx, y: gy1 },
            side: 'right',
            text:
              g0.ys.length > 2
                ? `${g0.ys.length - 1}×${p.beamHolePitch}=${(g0.ys.length - 1) * p.beamHolePitch}`
                : undefined,
          });
        }
      }
      const nb = l.beamHoles[0].ys.length + l.beamHoles[1].ys.length;
      if (beamAnchor && nb > 0) {
        callouts.push({
          anchor: beamAnchor,
          text: `${nb}×Ø${p.beamHoleDiameter} 深${f.depth ?? 0} 横梁孔`,
          dir: 1,
        });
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
    callouts.push({ anchor, text: featureCallout(f), dir: anchor.x > W * 0.75 ? -1 : 1 });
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
      callouts.push({ anchor, text, dir: cr.dir.x > 0 ? -1 : 1 });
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
        });
      }
    }
  }

  // 用户添加的尺寸
  for (const md of doc.dimensions ?? []) {
    if (md.view !== face) continue;
    const p1 = toView(md.from);
    const p2 = toView(md.to);
    const axis = manualAxis(md);
    const side: DimSide =
      axis === 'x'
        ? (p1.y + p2.y) / 2 >= D / 2
          ? 'above'
          : 'below'
        : (p1.x + p2.x) / 2 <= W / 2
          ? 'left'
          : 'right';
    dims.push({ axis, p1, p2, side, text: md.text || undefined, chain: `manual-${md.id}` });
  }

  // 自定义尺寸可吸附的点：外形与特征轮廓的端点、孔心
  const snaps: Point[] = [];
  const addPts = (p: Path) => {
    for (const s of p) if (s.k !== 'Z') snaps.push(s.p);
  };
  addPts(transformPath(outlinePath(doc), m));
  for (const df of features) {
    const edge = edgeOf(df.feature);
    const half = edgeOpening(df.feature) / 2;
    for (const inst of df.instances) {
      addPts(inst.shape);
      if (df.feature.kind === 'hole') snaps.push(inst.origin);
      // 桌沿开口在板边上的两个角点（轮廓本身伸出板边一点，端点不在板上）
      if (edge) {
        const o = inst.origin;
        const along = edge === 'front' || edge === 'back';
        for (const s of [-1, 1]) {
          snaps.push(along ? { x: o.x + s * half, y: o.y } : { x: o.x, y: o.y + s * half });
        }
      }
      for (const e of inst.extras) {
        if (e.kind !== 'hole') continue;
        const ps = e.path.flatMap((s) => (s.k === 'Z' ? [] : [s.p]));
        const xs = ps.map((p) => p.x);
        const ys = ps.map((p) => p.y);
        snaps.push({
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: (Math.min(...ys) + Math.max(...ys)) / 2,
        });
      }
    }
  }

  // 只保留板范围内的点并去重
  const seenSnap = new Set<string>();
  const snapsIn = snaps.filter((p) => {
    if (p.x < -0.01 || p.x > W + 0.01 || p.y < -0.01 || p.y > D + 0.01) return false;
    const key = `${formatMm(p.x)},${formatMm(p.y)}`;
    if (seenSnap.has(key)) return false;
    seenSnap.add(key);
    return true;
  });

  const placed = placeDims(dims);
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
    snaps: snapsIn,
    callouts,
    margin: {
      above: Math.max(band('above'), calloutPad),
      below: band('below') + 9,
      left: Math.max(band('left'), calloutPad),
      right: Math.max(band('right'), calloutPad),
    },
  };
}

/** 把视图画到图纸上：frame 给出视图原点位置与比例 */
export function drawPlan(svg: SvgBuilder, view: PlanView, frame: ViewFrame) {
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
    const cls = df.visible ? 'f' : 'h';
    for (const inst of df.instances) {
      inner.path(d(inst.shape), cls);
      for (const e of inst.extras) {
        if (e.kind === 'countersink' && f.kind === 'hole') {
          const csSide = f.params.countersink?.side ?? 'top';
          inner.path(d(e.path), csSide === view.face ? 'f' : 'h');
        } else if (e.kind === 'phantom') {
          inner.path(d(e.path), 'p');
        } else if (e.kind === 'thin') {
          inner.path(d(e.path), 't');
        } else if (e.kind === 'hole') {
          inner.path(d(e.path), cls);
        }
      }
    }
  }
  svg.group(inner, `clip-path="url(#${clipId})"`);

  // 圆孔中心线
  for (const df of view.features) {
    if (df.feature.kind !== 'hole') continue;
    const r = (df.feature.params.diameter / 2) * frame.k + 1.5 * u;
    for (const inst of df.instances) {
      const c = { x: frame.ox + inst.origin.x * frame.k, y: frame.oy - inst.origin.y * frame.k };
      svg.line(c.x - r, c.y, c.x + r, c.y, 'c');
      svg.line(c.x, c.y - r, c.x, c.y + r, 'c');
    }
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
    const q = drawDim(svg, frame, dim, {
      boxes: obs.boxes,
      segs: obs.segs.filter((sg) => !own.has(sg)),
    });
    obs.boxes.push(q);
  });
  // 引出文字只能放在本视图预留的范围内
  const bounds: Box = {
    l: frame.ox - view.margin.left,
    r: frame.ox + view.width * frame.k + view.margin.right,
    t: frame.oy - view.depth * frame.k - view.margin.above,
    b: frame.oy + view.margin.below - 8,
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
    // 找既不压字压线、引出线又不穿过文字、且不出界的位置；找不到时取冲突最少的
    let best: { elbow: Point; dx: number; n: number } | null = null;
    search: for (const [hx, vy] of offsets) {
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
    drawLeader(svg, a, chosen.elbow, c.text, w, u);
  }

  const bottom = frame.oy + view.margin.below - 3;
  svg.text(frame.ox + (view.width * frame.k) / 2, bottom, view.title, 'tl', 'middle');
}
