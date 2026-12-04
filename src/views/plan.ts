import {
  DIM_GAP,
  DIM_STEP,
  type DimSide,
  drawDim,
  drawLeader,
  type LinearDim,
  type PlacedDim,
  placeDims,
  tierCount,
  type ViewFrame,
} from '../dimension';
import {
  type Feature,
  type FeatureInstance,
  featureCallout,
  featureInstances,
  rotationOf,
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
  compose,
  ellipse,
  IDENTITY,
  type Path,
  type Point,
  polyline,
  rotation,
  stadium,
  toSvgD,
  transformPath,
  translation,
} from '../geometry/path';
import { profileInset } from '../geometry/profile';
import type { SlabDocument } from '../model/document';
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

/** 正面视图沿用板面坐标；反面视图从下往上看，左右镜像 */
function viewAffine(face: PlanFace, width: number): Affine {
  return face === 'bottom' ? { a: -1, b: 0, c: 0, d: 1, e: width, f: 0 } : IDENTITY;
}

/** 特征是否在该视图中可见 */
export function visibleIn(f: Feature, face: PlanFace): boolean {
  return f.face === 'through' || f.face === face;
}

/** 特征的尺寸是否标在该视图：贯穿特征只标在正面 */
function dimensionedIn(f: Feature, face: PlanFace): boolean {
  return f.face === face || (f.face === 'through' && face === 'top');
}

/** 引出线起点（局部坐标），落在特征轮廓上 */
function leaderAnchorLocal(f: Feature): Point {
  switch (f.kind) {
    case 'hole': {
      const r = f.params.diameter / 2;
      return { x: r * Math.SQRT1_2, y: r * Math.SQRT1_2 };
    }
    case 'slot':
      return { x: 0, y: f.params.width / 2 };
    case 'rectCut':
      return { x: 0, y: f.params.height / 2 };
    case 'channel':
      return { x: 0, y: f.params.width / 2 };
    case 'notch':
      return { x: 0, y: f.params.depth / 2 };
  }
}

function insetLines(doc: SlabDocument, face: PlanFace): Path[] {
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

export function buildPlan(doc: SlabDocument, face: PlanFace): PlanView {
  const size = outlineSize(doc);
  const { width: W, depth: D } = size;
  const m = viewAffine(face, W);
  const toView = (p: Point) => apply(m, p);

  const features: DrawnFeature[] = doc.features.map((f) => ({
    feature: f,
    visible: visibleIn(f, face),
    through: f.face === 'through',
    instances: featureInstances(f, size).map((inst) => ({
      ...inst,
      origin: toView(inst.origin),
      shape: transformPath(inst.shape, m),
      countersink: inst.countersink ? transformPath(inst.countersink, m) : null,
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
  for (const df of features) {
    const f = df.feature;
    if (!dimensionedIn(f, face)) continue;
    const first = df.instances[0];
    if (!first) continue;
    const o = first.origin;
    const alongX = f.kind !== 'notch' || f.params.side === 'front' || f.params.side === 'back';
    const alongY = f.kind !== 'notch' || f.params.side === 'left' || f.params.side === 'right';
    if (alongX) {
      // 参考边：右侧定位从右边量，其余从左边量；反面视图镜像后参考边随之换边
      const refX = toView({ x: f.placement.x.from === 'right' ? W : 0, y: 0 }).x;
      dims.push({ axis: 'x', p1: { x: refX, y: D }, p2: o, side: 'above' });
    }
    if (alongY) {
      const refY = f.placement.y.from === 'back' ? D : 0;
      dims.push({ axis: 'y', p1: { x: 0, y: refY }, p2: o, side: 'left' });
    }
    const a = f.array;
    if (a) {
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
            text: `${nx - 1}×${a.pitchX}=${(nx - 1) * a.pitchX}`,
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
            text: `${ny - 1}×${a.pitchY}=${(ny - 1) * a.pitchY}`,
          });
      }
    }
    const rot = rotationOf(f);
    // 镜像是对合变换，再映射一次即回到板面坐标
    const op = toView(o);
    const anchor = toView(
      apply(compose(translation(op.x, op.y), rotation(rot)), leaderAnchorLocal(f)),
    );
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

  // 贯穿缺口：用白色填充切断板边
  for (const df of view.features) {
    if (df.through && df.feature.kind === 'notch') {
      for (const inst of df.instances) svg.path(d(inst.shape), 'cut');
    }
  }

  const inner = new SvgBuilder();
  for (const df of view.features) {
    const cls = df.visible ? 'f' : 'h';
    for (const inst of df.instances) {
      inner.path(d(inst.shape), cls);
      if (inst.countersink && df.feature.kind === 'hole') {
        const csSide = df.feature.params.countersink?.side ?? 'top';
        inner.path(d(inst.countersink), csSide === view.face ? 'f' : 'h');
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

  for (const dim of view.dims) drawDim(svg, frame, dim);

  // 引出文字互相避让：与已放置的文字框重叠时把折点继续往上抬
  const placed: Array<{ l: number; r: number; t: number; b: number }> = [];
  const hit = (q: (typeof placed)[number]) =>
    placed.some((p) => q.l < p.r && q.r > p.l && q.t < p.b && q.b > p.t);
  for (const c of view.callouts) {
    const a = { x: frame.ox + c.anchor.x * frame.k, y: frame.oy - c.anchor.y * frame.k };
    const w = textWidth(c.text, 3) + 1;
    const elbow = { x: a.x + c.dir * 5, y: a.y - 5 };
    const box = () => {
      const x2 = elbow.x + c.dir * w;
      return {
        l: Math.min(elbow.x, x2),
        r: Math.max(elbow.x, x2),
        t: elbow.y - 4,
        b: elbow.y + 0.5,
      };
    };
    for (let i = 0; i < 12 && hit(box()); i++) elbow.y -= 4.5;
    placed.push(box());
    drawLeader(svg, a, elbow, c.text, w);
  }

  const bottom = frame.oy + view.margin.below - 3;
  svg.text(frame.ox + (view.width * frame.k) / 2, bottom, view.title, 'tl', 'middle');
}
