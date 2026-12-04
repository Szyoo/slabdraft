import type { Mm } from '../model/types';

export interface Point {
  x: Mm;
  y: Mm;
}

/**
 * 路径段。坐标系为板面坐标：原点在左前角，x 向右，y 向后（数学坐标，y 朝上）。
 * 圆弧 sweep 沿用 SVG 语义（1 = 角度增大方向，在数学坐标下即逆时针）。
 */
export type Seg =
  | { k: 'M'; p: Point }
  | { k: 'L'; p: Point }
  | { k: 'A'; rx: Mm; ry: Mm; rot: number; large: 0 | 1; sweep: 0 | 1; p: Point }
  | { k: 'Z' };

export type Path = Seg[];

/** 仿射变换 x' = a·x + c·y + e，y' = b·x + d·y + f；仅支持等比缩放、旋转与镜像 */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

export function apply(t: Affine, p: Point): Point {
  return { x: t.a * p.x + t.c * p.y + t.e, y: t.b * p.x + t.d * p.y + t.f };
}

/** 先 inner 后 outer */
export function compose(outer: Affine, inner: Affine): Affine {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f,
  };
}

export function rotation(deg: number): Affine {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
}

export function translation(x: Mm, y: Mm): Affine {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

function det(t: Affine): number {
  return t.a * t.d - t.b * t.c;
}

function scaleOf(t: Affine): number {
  return Math.sqrt(Math.abs(det(t)));
}

function angleOf(t: Affine): number {
  return (Math.atan2(t.b, t.a) * 180) / Math.PI;
}

export function transformPath(path: Path, t: Affine): Path {
  const s = scaleOf(t);
  const flip = det(t) < 0;
  const ang = angleOf(t);
  return path.map((seg): Seg => {
    switch (seg.k) {
      case 'Z':
        return seg;
      case 'M':
      case 'L':
        return { k: seg.k, p: apply(t, seg.p) };
      default:
        return {
          k: 'A',
          rx: seg.rx * s,
          ry: seg.ry * s,
          // 椭圆转 180° 与自身重合，归一到 [0, 180)
          rot: (((flip ? ang - seg.rot : ang + seg.rot) % 180) + 180) % 180,
          large: seg.large,
          sweep: flip ? ((1 - seg.sweep) as 0 | 1) : seg.sweep,
          p: apply(t, seg.p),
        };
    }
  });
}

export function fmt(n: number): string {
  const v = Math.round(n * 1000) / 1000;
  return Object.is(v, -0) ? '0' : String(v);
}

export function toSvgD(path: Path): string {
  return path
    .map((seg) => {
      switch (seg.k) {
        case 'Z':
          return 'Z';
        case 'M':
        case 'L':
          return `${seg.k}${fmt(seg.p.x)} ${fmt(seg.p.y)}`;
        default:
          return `A${fmt(seg.rx)} ${fmt(seg.ry)} ${fmt(seg.rot)} ${seg.large} ${seg.sweep} ${fmt(seg.p.x)} ${fmt(seg.p.y)}`;
      }
    })
    .join('');
}

const p = (x: Mm, y: Mm): Point => ({ x, y });

/** 以原点为圆心的圆 */
export function circle(r: Mm): Path {
  return ellipse(r, r);
}

export function ellipse(rx: Mm, ry: Mm): Path {
  return [
    { k: 'M', p: p(rx, 0) },
    { k: 'A', rx, ry, rot: 0, large: 0, sweep: 1, p: p(-rx, 0) },
    { k: 'A', rx, ry, rot: 0, large: 0, sweep: 1, p: p(rx, 0) },
    { k: 'Z' },
  ];
}

/** 以原点为中心的跑道形（长圆）：length 沿 x，width 沿 y；length < width 时退化为竖向 */
export function stadium(length: Mm, width: Mm): Path {
  if (length < width) return transformPath(stadium(width, length), rotation(90));
  const r = width / 2;
  const h = length / 2 - r;
  if (h <= 1e-9) return circle(r);
  return [
    { k: 'M', p: p(-h, -r) },
    { k: 'L', p: p(h, -r) },
    { k: 'A', rx: r, ry: r, rot: 0, large: 0, sweep: 1, p: p(h, r) },
    { k: 'L', p: p(-h, r) },
    { k: 'A', rx: r, ry: r, rot: 0, large: 0, sweep: 1, p: p(-h, -r) },
    { k: 'Z' },
  ];
}

/** 以原点为中心的圆角矩形；radii 顺序：左下、右下、右上、左上 */
export function roundedRect(w: Mm, h: Mm, radii: [Mm, Mm, Mm, Mm] | Mm = 0): Path {
  const lim = Math.min(w, h) / 2;
  const [r0, r1, r2, r3] = (typeof radii === 'number' ? [radii, radii, radii, radii] : radii).map(
    (r) => Math.max(0, Math.min(r, lim)),
  ) as [Mm, Mm, Mm, Mm];
  const x0 = -w / 2;
  const x1 = w / 2;
  const y0 = -h / 2;
  const y1 = h / 2;
  const arc = (r: Mm, to: Point): Seg[] =>
    r > 0 ? [{ k: 'A', rx: r, ry: r, rot: 0, large: 0, sweep: 1, p: to }] : [];
  return [
    { k: 'M', p: p(x0 + r0, y0) },
    { k: 'L', p: p(x1 - r1, y0) },
    ...arc(r1, p(x1, y0 + r1)),
    { k: 'L', p: p(x1, y1 - r2) },
    ...arc(r2, p(x1 - r2, y1)),
    { k: 'L', p: p(x0 + r3, y1) },
    ...arc(r3, p(x0, y1 - r3)),
    { k: 'L', p: p(x0, y0 + r0) },
    ...arc(r0, p(x0 + r0, y0)),
    { k: 'Z' },
  ];
}

export function polyline(points: Point[], closed = false): Path {
  const segs: Path = points.map((pt, i) => ({ k: i === 0 ? 'M' : 'L', p: pt }) as Seg);
  if (closed) segs.push({ k: 'Z' });
  return segs;
}

/** 椭圆弧端点参数 → 圆心参数（SVG 规范 F.6.5），按 n 段折线取点（不含起点） */
function arcPoints(p0: Point, s: Seg & { k: 'A' }, n: number): Point[] {
  const p1 = s.p;
  let { rx, ry } = s;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx < 1e-9 || ry < 1e-9) return [p1];
  const phi = (s.rot * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const coef = (s.large !== s.sweep ? 1 : -1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1) / ry;
  const cyp = (-coef * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0.x + p1.x) / 2;
  const cy = sin * cxp + cos * cyp + (p0.y + p1.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const ux = (x1 - cxp) / rx;
  const uy = (y1 - cyp) / ry;
  const t1 = ang(1, 0, ux, uy);
  let dt = ang(ux, uy, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!s.sweep && dt > 0) dt -= 2 * Math.PI;
  if (s.sweep && dt < 0) dt += 2 * Math.PI;
  const out: Point[] = [];
  for (let i = 1; i <= n; i++) {
    const t = t1 + (dt * i) / n;
    out.push({
      x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
      y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos,
    });
  }
  return out;
}

/** 把路径展平为线段（弧按 arcSteps 段折线近似），用于碰撞检测 */
export function pathSegments(path: Path, arcSteps = 8): Array<[Point, Point]> {
  const out: Array<[Point, Point]> = [];
  let start: Point | null = null;
  let cur: Point | null = null;
  for (const s of path) {
    if (s.k === 'M') {
      start = cur = s.p;
    } else if (s.k === 'L') {
      if (cur) out.push([cur, s.p]);
      cur = s.p;
    } else if (s.k === 'A') {
      if (cur) {
        let prev = cur;
        for (const q of arcPoints(cur, s, arcSteps)) {
          out.push([prev, q]);
          prev = q;
        }
      }
      cur = s.p;
    } else {
      if (cur && start && Math.hypot(cur.x - start.x, cur.y - start.y) > 1e-9) {
        out.push([cur, start]);
      }
      cur = start;
    }
  }
  return out;
}
