import { fmt, type Point } from '../geometry/path';
import { type SvgBuilder, textWidth } from '../sheet/svg';

/** 标注放在视图哪一侧 */
export type DimSide = 'above' | 'below' | 'left' | 'right';

/**
 * 线性尺寸。p1、p2 为视图坐标（毫米，x 向右、y 向上）；
 * axis 为 x 时标注水平距离，放在上/下侧；axis 为 y 时标注竖直距离，放在左/右侧。
 */
export interface LinearDim {
  axis: 'x' | 'y';
  p1: Point;
  p2: Point;
  side: DimSide;
  text?: string;
  /** 同一 chain 的尺寸画在同一道尺寸线上（连续尺寸） */
  chain?: string;
  /** 用户添加的尺寸 id，图上可点选删除 */
  manualId?: string;
  /** 自带尺寸的标识，图上删除后记入 hiddenDims */
  key?: string;
  /** 贴着被量的点画，不排到板外：尺寸线在两点 side 一侧 NEAR_GAP 处 */
  near?: boolean;
  /** 贴着画时一串尺寸共用的基准（视图坐标，横向尺寸为 y、竖向为 x），不设取本道两点 */
  nearRef?: number;
  /** 用户拖到的尺寸线位置（视图坐标，横向尺寸为 y、竖向为 x），设了就画在这里 */
  fixedAt?: number;
}

export interface PlacedDim extends LinearDim {
  tier: number;
}

/** 首道尺寸线距外形的距离、相邻尺寸线间距（图纸毫米） */
export const DIM_GAP = 8;
export const DIM_STEP = 7;
/** 贴着对象画的尺寸，尺寸线离被量点的距离（图纸毫米） */
export const NEAR_GAP = 5;

export function dimValue(d: LinearDim): number {
  return d.axis === 'x' ? Math.abs(d.p2.x - d.p1.x) : Math.abs(d.p2.y - d.p1.y);
}

export function formatMm(v: number): string {
  return fmt(Math.round(v * 10) / 10);
}

/**
 * 去重、剔除零长度，并按侧分层：短的靠里，长的靠外；
 * 同一 chain 的尺寸共用一层，等长时连续尺寸比总尺寸靠里。
 */
export function placeDims(dims: LinearDim[]): PlacedDim[] {
  const seen = new Set<string>();
  const groups = new Map<string, { side: string; chain: boolean; dims: LinearDim[] }>();
  let n = 0;
  const out: PlacedDim[] = [];
  for (const d of dims) {
    const v = dimValue(d);
    if (v < 0.05) continue;
    // 拖到指定位置的不分层
    if (d.fixedAt !== undefined) {
      out.push({ ...d, tier: 0 });
      continue;
    }
    const a = d.axis === 'x' ? Math.min(d.p1.x, d.p2.x) : Math.min(d.p1.y, d.p2.y);
    // 贴着对象的按基准线分组，在那里另起层，不占板外的层
    const sk = d.near ? `near|${d.side}|${formatMm(d.nearRef ?? 0)}` : d.side;
    const key = `${sk}|${formatMm(a)}|${formatMm(v)}|${d.text ?? ''}|${d.chain ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const gk = d.chain ? `${sk}|${d.chain}` : `#${n++}`;
    const g = groups.get(gk) ?? { side: sk, chain: !!d.chain, dims: [] };
    g.dims.push(d);
    groups.set(gk, g);
  }
  const span = (g: { dims: LinearDim[] }) => {
    const vs = g.dims.flatMap((d) => (d.axis === 'x' ? [d.p1.x, d.p2.x] : [d.p1.y, d.p2.y]));
    return Math.max(...vs) - Math.min(...vs);
  };
  const bySide = new Map<string, Array<{ chain: boolean; dims: LinearDim[] }>>();
  for (const g of groups.values()) {
    const list = bySide.get(g.side) ?? [];
    list.push(g);
    bySide.set(g.side, list);
  }
  for (const list of bySide.values()) {
    list.sort((a, b) => span(a) - span(b) || Number(b.chain) - Number(a.chain));
    list.forEach((g, tier) => {
      for (const d of g.dims) out.push({ ...d, tier });
    });
  }
  return out;
}

export interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

export function tierCount(dims: PlacedDim[], side: DimSide): number {
  let n = 0;
  for (const d of dims) {
    if (d.side === side && !d.near && d.fixedAt === undefined) n = Math.max(n, d.tier + 1);
  }
  return n;
}

/** 视图在图纸上的映射：视图坐标 → 图纸坐标 */
export interface ViewFrame {
  /** 视图坐标原点在图纸上的位置 */
  ox: number;
  oy: number;
  /** 图纸毫米 / 实物毫米 */
  k: number;
  /** 视图外形包围盒（视图坐标） */
  width: number;
  depth: number;
  /**
   * 标注缩放：尺寸线间距、箭头、文字等标注元素的大小倍数，默认 1。
   * 屏幕上放大查看时取 1/放大倍数，标注在屏幕上保持原大小
   */
  u?: number;
}

export function toPaper(f: ViewFrame, p: Point): Point {
  return { x: f.ox + p.x * f.k, y: f.oy - p.y * f.k };
}

function arrow(svg: SvgBuilder, tip: Point, dx: number, dy: number, u = 1) {
  // dx, dy：箭头指向的单位方向
  const L = 1.8 * u;
  const W = 0.4 * u;
  const bx = tip.x - dx * L;
  const by = tip.y - dy * L;
  svg.path(
    `M${fmt(tip.x)} ${fmt(tip.y)}L${fmt(bx - dy * W)} ${fmt(by + dx * W)}L${fmt(bx + dy * W)} ${fmt(by - dx * W)}Z`,
    'da',
  );
}

export type Segment = [Point, Point];

/** 已占用的图纸区域：文字框与线段（图纸坐标） */
export interface Obstacles {
  boxes: Box[];
  segs: Segment[];
}

/** 线段是否穿过框（Liang–Barsky 裁剪） */
export function segHitsBox([p, q]: Segment, b: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const checks: Array<[number, number]> = [
    [-dx, p.x - b.l],
    [dx, b.r - p.x],
    [-dy, p.y - b.t],
    [dy, b.b - p.y],
  ];
  for (const [pp, qq] of checks) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
    } else {
      const r = qq / pp;
      if (pp < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 < t1;
}

/** 两线段是否相交（不含端点相接） */
export function segsCross([a, b]: Segment, [c, d]: Segment): boolean {
  const o = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(a, b, c);
  const d2 = o(a, b, d);
  const d3 = o(c, d, a);
  const d4 = o(c, d, b);
  return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
}

const PAD = 0.6;

/** 框（四周留 PAD 空隙）与已占用区域冲突的程度：压字记 10，压线记 1 */
export function collision(q: Box, obs: Obstacles, u = 1): number {
  const pad = PAD * u;
  const g = { l: q.l - pad, r: q.r + pad, t: q.t - pad, b: q.b + pad };
  let n = 0;
  for (const p of obs.boxes) if (g.l < p.r && g.r > p.l && g.t < p.b && g.b > p.t) n += 10;
  for (const s of obs.segs) if (segHitsBox(s, q)) n += 1;
  return n;
}

interface DimGeometry {
  /** 尺寸线位置（x 轴为 y 值，y 轴为 x 值）与两端（沿线方向） */
  at: number;
  lo: number;
  hi: number;
  /** 尺寸界线 + 尺寸线 */
  segs: Segment[];
}

const EXT0 = 1.5;
const GAP0 = 1;

function dimGeometry(f: ViewFrame, d: PlacedDim): DimGeometry {
  const a = toPaper(f, d.p1);
  const b = toPaper(f, d.p2);
  const u = f.u ?? 1;
  const off = (DIM_GAP + d.tier * DIM_STEP) * u;
  const GAP = GAP0 * u;
  const EXT = EXT0 * u;
  const near = (NEAR_GAP + d.tier * DIM_STEP) * u;
  if (d.fixedAt !== undefined) {
    // 拖到的位置：尺寸界线从各点伸向尺寸线
    const fx = toPaper(f, { x: d.fixedAt, y: d.fixedAt });
    if (d.axis === 'x') {
      const y = fx.y;
      const [l, r] = a.x <= b.x ? [a.x, b.x] : [b.x, a.x];
      const segs: Segment[] = [a, b].map((p) => {
        const s = y >= p.y ? 1 : -1;
        return [
          { x: p.x, y: p.y + s * Math.min(GAP, Math.abs(y - p.y)) },
          { x: p.x, y: y + s * EXT },
        ];
      });
      segs.push([
        { x: l, y },
        { x: r, y },
      ]);
      return { at: y, lo: l, hi: r, segs };
    }
    const x = fx.x;
    const [t, bt] = a.y <= b.y ? [a.y, b.y] : [b.y, a.y];
    const segs: Segment[] = [a, b].map((p) => {
      const s = x >= p.x ? 1 : -1;
      return [
        { x: p.x + s * Math.min(GAP, Math.abs(x - p.x)), y: p.y },
        { x: x + s * EXT, y: p.y },
      ];
    });
    segs.push([
      { x, y: t },
      { x, y: bt },
    ]);
    return { at: x, lo: t, hi: bt, segs };
  }
  if (d.axis === 'x') {
    const ref = d.nearRef !== undefined ? toPaper(f, { x: 0, y: d.nearRef }).y : undefined;
    const y = d.near
      ? d.side === 'above'
        ? (ref ?? Math.min(a.y, b.y)) - near
        : (ref ?? Math.max(a.y, b.y)) + near
      : d.side === 'above'
        ? f.oy - f.depth * f.k - off
        : f.oy + off;
    const dir = d.side === 'above' ? -1 : 1;
    const [l, r] = a.x <= b.x ? [a.x, b.x] : [b.x, a.x];
    const segs: Segment[] = [a, b].map((p) => [
      { x: p.x, y: p.y + dir * GAP },
      { x: p.x, y: y + dir * EXT },
    ]);
    segs.push([
      { x: l, y },
      { x: r, y },
    ]);
    return { at: y, lo: l, hi: r, segs };
  }
  const refX = d.nearRef !== undefined ? toPaper(f, { x: d.nearRef, y: 0 }).x : undefined;
  const x = d.near
    ? d.side === 'left'
      ? (refX ?? Math.min(a.x, b.x)) - near
      : (refX ?? Math.max(a.x, b.x)) + near
    : d.side === 'left'
      ? f.ox - off
      : f.ox + f.width * f.k + off;
  const dir = d.side === 'left' ? -1 : 1;
  const [t, bt] = a.y <= b.y ? [a.y, b.y] : [b.y, a.y];
  const segs: Segment[] = [a, b].map((p) => [
    { x: p.x + dir * GAP, y: p.y },
    { x: x + dir * EXT, y: p.y },
  ]);
  segs.push([
    { x, y: t },
    { x, y: bt },
  ]);
  return { at: x, lo: t, hi: bt, segs };
}

/** 尺寸占用的线段（尺寸界线与尺寸线），供其他文字避让 */
export function dimSegments(f: ViewFrame, d: PlacedDim): Segment[] {
  return dimGeometry(f, d).segs;
}

/**
 * 画一道尺寸，返回尺寸文字所占的框（图纸坐标）。
 * 文字优先放在尺寸线中间外侧；放不下或与已占用区域冲突时，
 * 依次尝试两端外侧、线的内侧，都不行时取冲突最少的位置。
 */
export function drawDim(
  svg: SvgBuilder,
  f: ViewFrame,
  d: PlacedDim,
  obs: Obstacles = { boxes: [], segs: [] },
): Box {
  const g = dimGeometry(f, d);
  for (const [p, q] of g.segs) svg.line(p.x, p.y, q.x, q.y, 'd');
  const text = d.text ?? formatMm(dimValue(d));
  const u = f.u ?? 1;
  const tw = textWidth(text, 3 * u);
  const fits = g.hi - g.lo >= tw + u;
  // 贴着对象的长尺寸，文字还可沿线错开，避开穿过的线
  const inside =
    fits && d.near
      ? [0.3, 0.7, 0.2, 0.8].filter((k) => (g.hi - g.lo) * Math.min(k, 1 - k) >= tw / 2 + u)
      : [];
  const along = [
    ...(fits ? [(g.lo + g.hi) / 2] : []),
    ...inside.map((k) => g.lo + (g.hi - g.lo) * k),
    g.hi + 1.5 * u + tw / 2,
    g.lo - 1.5 * u - tw / 2,
    g.hi + 2.5 * u + tw * 1.5,
    g.lo - 2.5 * u - tw * 1.5,
  ];
  const at = g.at;
  // x 轴：线上方基线 at-0.8，线下方基线 at+3.2；y 轴竖排文字：线左侧 at-0.8，线右侧 at+3.2（再乘 u）
  const boxOf = (c: number, inner: boolean): Box => {
    const [n0, n1] = inner ? [at + 0.5 * u, at + 4 * u] : [at - 3.8 * u, at - 0.3 * u];
    return d.axis === 'x'
      ? { l: c - tw / 2, r: c + tw / 2, t: n0, b: n1 }
      : { l: n0, r: n1, t: c - tw / 2, b: c + tw / 2 };
  };
  let best: { c: number; inner: boolean; q: Box; n: number } | null = null;
  for (const inner of [false, true]) {
    for (const c of along) {
      const q = boxOf(c, inner);
      // 贴着对象的尺寸，文字跑到板外视为冲突
      const out =
        d.near &&
        (q.l < f.ox || q.r > f.ox + f.width * f.k || q.t < f.oy - f.depth * f.k || q.b > f.oy);
      const n = collision(q, obs, u) + (out ? 20 : 0);
      if (!best || n < best.n) best = { c, inner, q, n };
      if (n === 0) break;
    }
    if (best?.n === 0) break;
  }
  const { c, inner, q } = best ?? {
    c: along[0] ?? 0,
    inner: false,
    q: boxOf(along[0] ?? 0, false),
  };
  const base = inner ? at + 3.2 * u : at - 0.8 * u;
  if (d.axis === 'x') svg.text(c, base, text, 'tx dt', 'middle');
  else svg.text(base, c, text, 'tx dt', 'middle', -90);
  if (d.axis === 'x') {
    arrow(svg, { x: g.lo, y: at }, -1, 0, u);
    arrow(svg, { x: g.hi, y: at }, 1, 0, u);
  } else {
    arrow(svg, { x: at, y: g.lo }, 0, -1, u);
    arrow(svg, { x: at, y: g.hi }, 0, 1, u);
  }
  return q;
}

/** 引出线 + 文字：从 anchor 斜向引出到 elbow，再水平延伸并写字 */
export function drawLeader(
  svg: SvgBuilder,
  anchor: Point,
  elbow: Point,
  text: string,
  width: number,
  u = 1,
) {
  const toRight = elbow.x >= anchor.x;
  const end = { x: elbow.x + (toRight ? width : -width), y: elbow.y };
  svg.line(anchor.x, anchor.y, elbow.x, elbow.y, 'd');
  svg.line(elbow.x, elbow.y, end.x, end.y, 'd');
  // 起点画小箭头指向特征轮廓（不用圆点，免得看成孔）
  const len = Math.hypot(anchor.x - elbow.x, anchor.y - elbow.y) || 1;
  arrow(svg, anchor, (anchor.x - elbow.x) / len, (anchor.y - elbow.y) / len, u);
  svg.text(
    toRight ? elbow.x + 0.5 * u : end.x + 0.5 * u,
    elbow.y - 0.8 * u,
    text,
    'tx dt',
    'start',
  );
}
