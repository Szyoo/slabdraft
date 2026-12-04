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
}

export interface PlacedDim extends LinearDim {
  tier: number;
}

/** 首道尺寸线距外形的距离、相邻尺寸线间距（图纸毫米） */
export const DIM_GAP = 8;
export const DIM_STEP = 7;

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
  const groups = new Map<string, { side: DimSide; chain: boolean; dims: LinearDim[] }>();
  let n = 0;
  for (const d of dims) {
    const v = dimValue(d);
    if (v < 0.05) continue;
    const a = d.axis === 'x' ? Math.min(d.p1.x, d.p2.x) : Math.min(d.p1.y, d.p2.y);
    const key = `${d.side}|${formatMm(a)}|${formatMm(v)}|${d.text ?? ''}|${d.chain ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const gk = d.chain ? `${d.side}|${d.chain}` : `#${n++}`;
    const g = groups.get(gk) ?? { side: d.side, chain: !!d.chain, dims: [] };
    g.dims.push(d);
    groups.set(gk, g);
  }
  const span = (g: { dims: LinearDim[] }) => {
    const vs = g.dims.flatMap((d) => (d.axis === 'x' ? [d.p1.x, d.p2.x] : [d.p1.y, d.p2.y]));
    return Math.max(...vs) - Math.min(...vs);
  };
  const bySide = new Map<DimSide, Array<{ chain: boolean; dims: LinearDim[] }>>();
  for (const g of groups.values()) {
    const list = bySide.get(g.side) ?? [];
    list.push(g);
    bySide.set(g.side, list);
  }
  const out: PlacedDim[] = [];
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
  for (const d of dims) if (d.side === side) n = Math.max(n, d.tier + 1);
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
}

export function toPaper(f: ViewFrame, p: Point): Point {
  return { x: f.ox + p.x * f.k, y: f.oy - p.y * f.k };
}

function arrow(svg: SvgBuilder, tip: Point, dx: number, dy: number) {
  // dx, dy：箭头指向的单位方向
  const L = 2.5;
  const W = 0.7;
  const bx = tip.x - dx * L;
  const by = tip.y - dy * L;
  svg.path(
    `M${fmt(tip.x)} ${fmt(tip.y)}L${fmt(bx - dy * W)} ${fmt(by + dx * W)}L${fmt(bx + dy * W)} ${fmt(by - dx * W)}Z`,
    'ar',
  );
}

function overlaps(q: Box, list: Box[]): boolean {
  return list.some((p) => q.l < p.r && q.r > p.l && q.t < p.b && q.b > p.t);
}

/**
 * 画一道尺寸，返回尺寸文字所占的框（图纸坐标）。
 * 文字优先放在尺寸线中间上方；放不下或与 occupied 中已有文字重叠时，
 * 依次尝试线的另一侧、两端外侧。
 */
export function drawDim(svg: SvgBuilder, f: ViewFrame, d: PlacedDim, occupied: Box[] = []): Box {
  const a = toPaper(f, d.p1);
  const b = toPaper(f, d.p2);
  const off = DIM_GAP + d.tier * DIM_STEP;
  const text = d.text ?? formatMm(dimValue(d));
  const EXT = 1.5;
  const GAP = 1;
  const tw = textWidth(text, 3);
  // 沿尺寸线方向的候选文字中心：[中心, 右/下外侧, 左/上外侧]；侧向：线外侧、线内侧
  const pick = (lo: number, hi: number, boxOf: (c: number, inner: boolean) => Box) => {
    const fits = hi - lo >= tw + 1;
    const along = [...(fits ? [(lo + hi) / 2] : []), hi + 1.5 + tw / 2, lo - 1.5 - tw / 2];
    for (const inner of [false, true]) {
      for (const c of along) {
        const q = boxOf(c, inner);
        if (!overlaps(q, occupied)) return { c, inner, q };
      }
    }
    const c = along[0] ?? (lo + hi) / 2;
    return { c, inner: false, q: boxOf(c, false) };
  };
  if (d.axis === 'x') {
    const top = f.oy - f.depth * f.k;
    const bottom = f.oy;
    const y = d.side === 'above' ? top - off : bottom + off;
    const dir = d.side === 'above' ? -1 : 1;
    for (const p of [a, b]) svg.line(p.x, p.y + dir * GAP, p.x, y + dir * EXT, 't');
    const [l, r] = a.x <= b.x ? [a.x, b.x] : [b.x, a.x];
    svg.line(l, y, r, y, 't');
    arrow(svg, { x: l, y }, -1, 0);
    arrow(svg, { x: r, y }, 1, 0);
    // 线上方基线 y-0.8；线下方基线 y+3.2
    const boxOf = (c: number, inner: boolean): Box =>
      inner
        ? { l: c - tw / 2, r: c + tw / 2, t: y + 0.6, b: y + 3.6 }
        : { l: c - tw / 2, r: c + tw / 2, t: y - 3.6, b: y - 0.4 };
    const { c, inner, q } = pick(l, r, boxOf);
    svg.text(c, inner ? y + 3.2 : y - 0.8, text, 'tx', 'middle');
    return q;
  }
  const left = f.ox;
  const right = f.ox + f.width * f.k;
  const x = d.side === 'left' ? left - off : right + off;
  const dir = d.side === 'left' ? -1 : 1;
  for (const p of [a, b]) svg.line(p.x + dir * GAP, p.y, x + dir * EXT, p.y, 't');
  const [t, bt] = a.y <= b.y ? [a.y, b.y] : [b.y, a.y];
  svg.line(x, t, x, bt, 't');
  arrow(svg, { x, y: t }, 0, -1);
  arrow(svg, { x, y: bt }, 0, 1);
  // 竖排文字（逆时针 90°）：线左侧基线 x-0.8；线右侧基线 x+3.2
  const boxOf = (c: number, inner: boolean): Box =>
    inner
      ? { l: x + 0.6, r: x + 3.6, t: c - tw / 2, b: c + tw / 2 }
      : { l: x - 3.6, r: x - 0.4, t: c - tw / 2, b: c + tw / 2 };
  const { c, inner, q } = pick(t, bt, boxOf);
  svg.text(inner ? x + 3.2 : x - 0.8, c, text, 'tx', 'middle', -90);
  return q;
}

/** 引出线 + 文字：从 anchor 斜向引出到 elbow，再水平延伸并写字 */
export function drawLeader(
  svg: SvgBuilder,
  anchor: Point,
  elbow: Point,
  text: string,
  width: number,
) {
  const toRight = elbow.x >= anchor.x;
  const end = { x: elbow.x + (toRight ? width : -width), y: elbow.y };
  svg.line(anchor.x, anchor.y, elbow.x, elbow.y, 't');
  svg.line(elbow.x, elbow.y, end.x, end.y, 't');
  svg.raw(`<circle class="ar" cx="${fmt(anchor.x)}" cy="${fmt(anchor.y)}" r=".45"/>`);
  svg.text(toRight ? elbow.x + 0.5 : end.x + 0.5, elbow.y - 0.8, text, 'tx', 'start');
}
