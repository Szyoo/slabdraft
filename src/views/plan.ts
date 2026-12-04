import {
  type Box,
  DIM_GAP,
  DIM_STEP,
  type DimSide,
  drawDim,
  drawLeader,
  formatMm,
  type LinearDim,
  type PlacedDim,
  placeDims,
  tierCount,
  type ViewFrame,
} from '../dimension';
import {
  dovetailSpan,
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
  polyline,
  stadium,
  toSvgD,
  transformPath,
  translation,
} from '../geometry/path';
import { profileInset } from '../geometry/profile';
import type { Board } from '../model/document';
import type { Side } from '../model/types';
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
  /** 视图四周需要预留的图纸空间（毫米） */
  margin: Record<DimSide, number>;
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

/** 特征是否画在该视图：升降桌架只在反面视图标出落位 */
function drawnIn(f: Feature, face: PlanFace): boolean {
  return f.kind !== 'liftFrame' || face === 'bottom';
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
    }
    if (f.kind === 'dovetail') {
      // 止位尺寸：槽端到板边
      const [s0, s1] = dovetailSpan(f, size);
      if (f.params.direction === 'y') {
        if (s0 > 0)
          dims.push({ axis: 'y', p1: { x: 0, y: 0 }, p2: { x: o.x, y: s0 }, side: 'left' });
        if (s1 < D)
          dims.push({ axis: 'y', p1: { x: o.x, y: s1 }, p2: { x: 0, y: D }, side: 'left' });
      } else {
        const ends = [s0 > 0 ? [0, s0] : null, s1 < W ? [s1, W] : null];
        for (const e of ends) {
          if (!e) continue;
          const [x1, x2] = e.map((x) => toView({ x: x ?? 0, y: 0 }).x);
          dims.push({
            axis: 'x',
            p1: { x: x1 ?? 0, y: D },
            p2: { x: x2 ?? 0, y: o.y },
            side: 'above',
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
        } else if (e.kind === 'dovetailBase' && df.visible) {
          // 燕尾槽底宽于槽口，从槽口看不到，画虚线
          inner.path(d(e.path), 'h');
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
    const r = (df.feature.params.diameter / 2) * frame.k + 1.5;
    for (const inst of df.instances) {
      const c = { x: frame.ox + inst.origin.x * frame.k, y: frame.oy - inst.origin.y * frame.k };
      svg.line(c.x - r, c.y, c.x + r, c.y, 'c');
      svg.line(c.x, c.y - r, c.x, c.y + r, 'c');
    }
  }

  // 已占用的文字框：尺寸文字、已放置的引出文字
  const placed: Box[] = [];
  for (const dim of view.dims) placed.push(drawDim(svg, frame, dim, placed));
  const hit = (q: Box) => placed.some((p) => q.l < p.r && q.r > p.l && q.t < p.b && q.b > p.t);
  // 引出文字只能放在本视图预留的范围内
  const bounds: Box = {
    l: frame.ox - view.margin.left,
    r: frame.ox + view.width * frame.k + view.margin.right,
    t: frame.oy - view.depth * frame.k - view.margin.above,
    b: frame.oy + view.margin.below - 8,
  };
  const inside = (q: Box) =>
    q.l >= bounds.l && q.r <= bounds.r && q.t >= bounds.t && q.b <= bounds.b;

  for (const c of view.callouts) {
    const a = { x: frame.ox + c.anchor.x * frame.k, y: frame.oy - c.anchor.y * frame.k };
    const w = textWidth(c.text, 3) + 1;
    const boxAt = (e: Point, dx: number): Box => {
      const x2 = e.x + dx * w;
      return { l: Math.min(e.x, x2) - 0.5, r: Math.max(e.x, x2) + 0.5, t: e.y - 4, b: e.y + 0.8 };
    };
    // 由近及远尝试四个斜向，先找既不压字又不出界的位置
    let best: { elbow: Point; dx: number } | null = null;
    search: for (const dist of [5, 8, 11, 14, 18, 23, 28]) {
      for (const [dx, dy] of [
        [c.dir, -1],
        [-c.dir, -1],
        [c.dir, 1],
        [-c.dir, 1],
      ] as const) {
        const elbow = { x: a.x + dx * dist, y: a.y + dy * dist };
        const q = boxAt(elbow, dx);
        if (!hit(q) && inside(q)) {
          best = { elbow, dx };
          break search;
        }
      }
    }
    if (!best) {
      // 实在放不下：沿原方向往上抬，至少不与其他引出文字重叠
      const elbow = { x: a.x + c.dir * 5, y: a.y - 5 };
      for (let i = 0; i < 12 && hit(boxAt(elbow, c.dir)); i++) elbow.y -= 4.5;
      best = { elbow, dx: c.dir };
    }
    placed.push(boxAt(best.elbow, best.dx));
    drawLeader(svg, a, best.elbow, c.text, w);
  }

  const bottom = frame.oy + view.margin.below - 3;
  svg.text(frame.ox + (view.width * frame.k) / 2, bottom, view.title, 'tl', 'middle');
}
