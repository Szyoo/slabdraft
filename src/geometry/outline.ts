import type { SlabDocument } from '../model/document';
import type { Corner, Mm, Side } from '../model/types';
import { ellipse, type Path, type Point, stadium, transformPath, translation } from './path';

export interface Size {
  width: Mm;
  depth: Mm;
}

/** 外形包围盒尺寸 */
export function outlineSize(doc: Pick<SlabDocument, 'outline'>): Size {
  const o = doc.outline;
  if (o.kind === 'circle') return { width: o.diameter, depth: o.diameter };
  return { width: o.width, depth: o.depth };
}

export function hasCorners(doc: Pick<SlabDocument, 'outline'>): boolean {
  return doc.outline.kind === 'rect';
}

/** 角部处理占用的边长（圆角为 R，倒角为 C），已按板尺寸限幅 */
export function cornerSize(c: Corner, size: Size): Mm {
  const lim = Math.min(size.width, size.depth) / 2;
  if (c.kind === 'radius') return Math.max(0, Math.min(c.r, lim));
  if (c.kind === 'chamfer') return Math.max(0, Math.min(c.c, lim));
  return 0;
}

/** 板外形路径（板面坐标，逆时针） */
export function outlinePath(doc: Pick<SlabDocument, 'outline' | 'corners'>): Path {
  const size = outlineSize(doc);
  const { width: w, depth: d } = size;
  const o = doc.outline;
  const center = translation(w / 2, d / 2);
  if (o.kind === 'circle' || o.kind === 'ellipse') {
    return transformPath(ellipse(w / 2, d / 2), center);
  }
  if (o.kind === 'stadium') return transformPath(stadium(w, d), center);

  const [c0, c1, c2, c3] = doc.corners;
  const k = doc.corners.map((c) => cornerSize(c, size)) as [Mm, Mm, Mm, Mm];
  const path: Path = [];
  const turn = (c: Corner, size: Mm, to: Point) => {
    if (size <= 0) return;
    if (c.kind === 'radius') {
      path.push({ k: 'A', rx: size, ry: size, rot: 0, large: 0, sweep: 1, p: to });
    } else {
      path.push({ k: 'L', p: to });
    }
  };
  path.push({ k: 'M', p: { x: k[0], y: 0 } });
  path.push({ k: 'L', p: { x: w - k[1], y: 0 } });
  turn(c1, k[1], { x: w, y: k[1] });
  path.push({ k: 'L', p: { x: w, y: d - k[2] } });
  turn(c2, k[2], { x: w - k[2], y: d });
  path.push({ k: 'L', p: { x: k[3], y: d } });
  turn(c3, k[3], { x: 0, y: d - k[3] });
  path.push({ k: 'L', p: { x: 0, y: k[0] } });
  turn(c0, k[0], { x: k[0], y: 0 });
  path.push({ k: 'Z' });
  return path;
}

/**
 * 某条边的直线段（矩形外形去掉两端角部；跑道形取直边）。
 * 圆形、椭圆没有直边，返回 null。
 */
export function straightEdge(
  doc: Pick<SlabDocument, 'outline' | 'corners'>,
  side: Side,
): [Point, Point] | null {
  const size = outlineSize(doc);
  const { width: w, depth: d } = size;
  const o = doc.outline;
  if (o.kind === 'circle' || o.kind === 'ellipse') return null;
  if (o.kind === 'stadium') {
    const horizontal = w >= d;
    const r = Math.min(w, d) / 2;
    if (horizontal && (side === 'front' || side === 'back')) {
      const y = side === 'front' ? 0 : d;
      return [
        { x: r, y },
        { x: w - r, y },
      ];
    }
    if (!horizontal && (side === 'left' || side === 'right')) {
      const x = side === 'left' ? 0 : w;
      return [
        { x, y: r },
        { x, y: d - r },
      ];
    }
    return null;
  }
  const k = doc.corners.map((c) => cornerSize(c, size)) as [Mm, Mm, Mm, Mm];
  switch (side) {
    case 'front':
      return [
        { x: k[0], y: 0 },
        { x: w - k[1], y: 0 },
      ];
    case 'right':
      return [
        { x: w, y: k[1] },
        { x: w, y: d - k[2] },
      ];
    case 'back':
      return [
        { x: w - k[2], y: d },
        { x: k[3], y: d },
      ];
    case 'left':
      return [
        { x: 0, y: d - k[3] },
        { x: 0, y: k[0] },
      ];
  }
}

/** 边的向内法向 */
export function inwardNormal(side: Side): Point {
  switch (side) {
    case 'front':
      return { x: 0, y: 1 };
    case 'back':
      return { x: 0, y: -1 };
    case 'left':
      return { x: 1, y: 0 };
    case 'right':
      return { x: -1, y: 0 };
  }
}
