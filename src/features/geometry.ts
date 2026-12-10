import type { Size } from '../geometry/outline';
import {
  apply,
  circle,
  compose,
  type Path,
  type Point,
  polyline,
  rotation,
  roundedRect,
  stadium,
  transformPath,
  translation,
} from '../geometry/path';
import type { Mm, Placement, Side } from '../model/types';
import { defaultLiftFrame, liftFrameLayout } from './liftFrame';
import { EDGE_CAPABLE, type Feature, type FeatureKind, type ReferenceParams } from './types';

/** 桌沿特征向板外多切出的余量，保证板边被完全切断 */
const EDGE_OVERSHOOT = 2;

/** 解析定位，得到特征参考点（板面坐标） */
export function resolvePlacement(pl: Placement, size: Size): Point {
  const x =
    pl.x.from === 'left'
      ? pl.x.offset
      : pl.x.from === 'right'
        ? size.width - pl.x.offset
        : size.width / 2 + pl.x.offset;
  const y =
    pl.y.from === 'front'
      ? pl.y.offset
      : pl.y.from === 'back'
        ? size.depth - pl.y.offset
        : size.depth / 2 + pl.y.offset;
  return { x, y };
}

/** 特征实际所在的桌沿（不支持桌沿的类型恒为 undefined） */
export function edgeOf(f: Feature): Side | undefined {
  return EDGE_CAPABLE.has(f.kind) ? f.edge : undefined;
}

/** 定位用到的坐标轴：桌沿特征只取沿边方向 */
export function placementAxes(f: Feature): { x: boolean; y: boolean } {
  const edge = edgeOf(f);
  if (edge)
    return { x: edge === 'front' || edge === 'back', y: edge === 'left' || edge === 'right' };
  // 升降桌架由自身参数定位
  if (f.kind === 'liftFrame') return { x: false, y: false };
  return { x: true, y: true };
}

const EDGE_ROTATION: Record<Side, number> = { front: 0, right: 90, back: 180, left: -90 };

/** 未展开阵列时的参考点 */
function baseOrigin(f: Feature, size: Size): Point {
  const c = resolvePlacement(f.placement, size);
  const edge = edgeOf(f);
  if (edge === 'front') return { x: c.x, y: 0 };
  if (edge === 'back') return { x: c.x, y: size.depth };
  if (edge === 'left') return { x: 0, y: c.y };
  if (edge === 'right') return { x: size.width, y: c.y };
  return c;
}

/** 阵列展开后每个实例的参考点 */
export function instanceOrigins(f: Feature, size: Size): Point[] {
  const base = baseOrigin(f, size);
  if (f.kind === 'liftFrame') {
    const l = liftFrameLayout(f.params, size);
    return [{ x: size.width / 2, y: l.columnY }];
  }
  const a = f.array;
  const out: Point[] = [];
  if (!a) out.push(base);
  else {
    const nx = Math.max(1, Math.floor(a.countX));
    const ny = Math.max(1, Math.floor(a.countY));
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        out.push({ x: base.x + i * a.pitchX, y: base.y + j * a.pitchY });
      }
    }
  }
  // 左右对称的加强筋：按板宽中线镜像出另一条
  if (f.kind === 'batten' && f.params.symmetric) {
    for (const p of [...out]) {
      const m = { x: size.width - p.x, y: p.y };
      if (!out.some((q) => Math.abs(q.x - m.x) < 1e-6 && Math.abs(q.y - m.y) < 1e-6)) out.push(m);
    }
  }
  return out;
}

/** 梯形：width1 在 y0 一侧，width2 在 y1 一侧 */
function trapezoid(w1: Mm, w2: Mm, y0: Mm, y1: Mm): Path {
  return polyline(
    [
      { x: -w1 / 2, y: y0 },
      { x: w1 / 2, y: y0 },
      { x: w2 / 2, y: y1 },
      { x: -w2 / 2, y: y1 },
    ],
    true,
  );
}

/** 桌沿形状（局部坐标：板边在 y=0，向内为 +y，向外多切 EDGE_OVERSHOOT） */
function edgeShape(f: Feature): Path {
  const o = EDGE_OVERSHOOT;
  const shift = (p: Path, h: Mm) => transformPath(p, translation(0, h / 2 - o));
  switch (f.kind) {
    case 'slot': {
      const { width, length } = f.params;
      const h = length + o;
      return shift(roundedRect(width, h, [0, 0, width / 2, width / 2]), h);
    }
    case 'rectCut': {
      const { width, height, cornerRadius } = f.params;
      const h = height + o;
      const r = Math.min(cornerRadius, height);
      return shift(roundedRect(width, h, [0, 0, r, r]), h);
    }
    case 'trapezoid': {
      const { width1, width2, height } = f.params;
      // 两腰沿原斜率延伸到板外
      const k = height > 0 ? (width1 - width2) / 2 / height : 0;
      return trapezoid(width1 + 2 * k * o, width2, -o, height);
    }
    default:
      return [];
  }
}

/** 特征在局部坐标（参考点为原点、未旋转）下的轮廓 */
export function localShape(f: Feature): Path {
  if (edgeOf(f)) return edgeShape(f);
  switch (f.kind) {
    case 'hole':
      return circle(f.params.diameter / 2);
    case 'slot':
      return stadium(f.params.length, f.params.width);
    case 'rectCut':
      return roundedRect(f.params.width, f.params.height, f.params.cornerRadius);
    case 'trapezoid':
      return trapezoid(f.params.width1, f.params.width2, -f.params.height / 2, f.params.height / 2);
    case 'channel':
      return roundedRect(f.params.length, f.params.width, 0);
    case 'batten':
      return roundedRect(f.params.length, f.params.width, 0);
    case 'liftFrame':
      // 按自身布局单独生成，见 featureInstances
      return [];
    case 'reference':
      return referenceShape(f.params);
  }
}

function referenceShape(r: ReferenceParams): Path {
  if (r.shape === 'circle') return circle(r.diameter / 2);
  if (r.shape === 'polygon') return r.points.length >= 3 ? polyline(r.points, true) : [];
  return roundedRect(r.width, r.height, Math.min(r.cornerRadius, r.width / 2, r.height / 2));
}

/** 参考物的外接尺寸（局部坐标，未旋转） */
export function referenceBox(p: ReferenceParams): {
  x0: Mm;
  x1: Mm;
  y0: Mm;
  y1: Mm;
} {
  if (p.shape === 'polygon' && p.points.length > 0) {
    const xs = p.points.map((q) => q.x);
    const ys = p.points.map((q) => q.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }
  const w = p.shape === 'circle' ? p.diameter : p.width;
  const h = p.shape === 'circle' ? p.diameter : p.height;
  return { x0: -w / 2, x1: w / 2, y0: -h / 2, y1: h / 2 };
}

export function rotationOf(f: Feature): number {
  const edge = edgeOf(f);
  if (edge) return EDGE_ROTATION[edge];
  if (f.kind === 'batten') return f.params.direction === 'y' ? 90 : 0;
  if (f.kind === 'liftFrame' || f.kind === 'hole') return 0;
  return f.placement.rotation;
}

/** 引出线起点（局部坐标），落在特征轮廓上 */
function leaderAnchorLocal(f: Feature): Point {
  if (edgeOf(f)) {
    const depth =
      f.kind === 'slot'
        ? f.params.length
        : f.kind === 'rectCut' || f.kind === 'trapezoid'
          ? f.params.height
          : 0;
    return { x: 0, y: depth / 2 };
  }
  switch (f.kind) {
    case 'hole': {
      const r = f.params.diameter / 2;
      return { x: r * Math.SQRT1_2, y: r * Math.SQRT1_2 };
    }
    case 'slot':
      return { x: 0, y: f.params.width / 2 };
    case 'rectCut':
    case 'trapezoid':
      return { x: 0, y: f.params.height / 2 };
    case 'channel':
      return { x: 0, y: f.params.width / 2 };
    case 'liftFrame':
      return { x: 0, y: f.params.beam ? f.params.beamWidth / 2 : 0 };
    case 'batten':
      return { x: f.params.length / 4, y: f.params.width / 2 };
    case 'reference': {
      if (f.params.shape === 'circle') {
        const r = f.params.diameter / 2;
        return { x: r * Math.SQRT1_2, y: r * Math.SQRT1_2 };
      }
      const b = referenceBox(f.params);
      if (f.params.shape === 'polygon') {
        // 取最靠后的一个顶点
        const top = f.params.points.reduce((a, q) => (q.y > a.y ? q : a), { x: 0, y: b.y0 });
        return top;
      }
      return { x: b.x1 / 2, y: b.y1 };
    }
  }
}

/**
 * 附加线：沉头外圈；升降桌架的支架 / 立柱 / 横梁（双点划线）、
 * 立柱对角线（细实线）与螺丝孔（可见轮廓）
 */
export interface FeatureExtra {
  path: Path;
  kind: 'countersink' | 'phantom' | 'thin' | 'hole';
}

export interface FeatureInstance {
  feature: Feature;
  origin: Point;
  /** 板面坐标下的轮廓 */
  shape: Path;
  extras: FeatureExtra[];
  /** 引出线起点 */
  anchor: Point;
}

function liftFrameGeometry(f: Feature & { kind: 'liftFrame' }, size: Size): FeatureExtra[] {
  const p = f.params;
  const l = liftFrameLayout(p, size);
  const out: FeatureExtra[] = [];
  const rect = (cx: Mm, cy: Mm, w: Mm, h: Mm): Path =>
    transformPath(roundedRect(w, h, 0), translation(cx, cy));
  for (const b of l.brackets) {
    out.push({ kind: 'phantom', path: rect(b.x, (b.y0 + b.y1) / 2, p.bracketWidth, b.y1 - b.y0) });
    const col =
      p.columnShape === 'round'
        ? transformPath(circle(p.columnX / 2), translation(b.x, l.columnY))
        : rect(b.x, l.columnY, p.columnX, p.columnY);
    out.push({ kind: 'phantom', path: col });
    const hx = p.columnX / 2;
    const hy = (p.columnShape === 'round' ? p.columnX : p.columnY) / 2;
    const r = p.columnShape === 'round' ? Math.SQRT1_2 : 1;
    for (const s of [-1, 1]) {
      out.push({
        kind: 'thin',
        path: polyline([
          { x: b.x - hx * r, y: l.columnY - s * hy * r },
          { x: b.x + hx * r, y: l.columnY + s * hy * r },
        ]),
      });
    }
    for (const y of b.holes) {
      out.push({
        kind: 'hole',
        path: transformPath(circle(p.holeDiameter / 2), translation(b.holeX, y)),
      });
    }
  }
  if (p.beam) {
    const [lb, rb] = l.brackets;
    const x0 = lb.x + p.columnX / 2;
    const x1 = rb.x - p.columnX / 2;
    const [hl, hr] = l.beamHoles;
    // 伸缩横梁：两端外管各包住本侧螺丝孔，中间是细一些的内管
    const a = Math.max(x0 + 40, hl.x + 40);
    const b = Math.min(x1 - 40, hr.x - 40);
    if (x1 > x0 && b - a > 20) {
      out.push({ kind: 'phantom', path: rect((x0 + a) / 2, l.columnY, a - x0, p.beamWidth) });
      out.push({ kind: 'phantom', path: rect((b + x1) / 2, l.columnY, x1 - b, p.beamWidth) });
      out.push({ kind: 'phantom', path: rect((a + b) / 2, l.columnY, b - a, p.beamWidth * 0.6) });
    } else if (x1 > x0) {
      out.push({ kind: 'phantom', path: rect((x0 + x1) / 2, l.columnY, x1 - x0, p.beamWidth) });
    }
    for (const g of [hl, hr]) {
      for (const y of g.ys) {
        out.push({
          kind: 'hole',
          path: transformPath(circle(p.beamHoleDiameter / 2), translation(g.x, y)),
        });
      }
    }
  }
  return out;
}

export function featureInstances(f: Feature, size: Size): FeatureInstance[] {
  const local = localShape(f);
  const rot = rotation(rotationOf(f));
  const anchorLocal = leaderAnchorLocal(f);
  const cs =
    f.kind === 'hole' && f.params.countersink ? circle(f.params.countersink.diameter / 2) : null;
  return instanceOrigins(f, size).map((origin) => {
    const t = compose(translation(origin.x, origin.y), rot);
    const anchor = apply(t, anchorLocal);
    if (f.kind === 'liftFrame') {
      // 引出点落在左支架外侧边上，靠后端
      const l = liftFrameLayout(f.params, size);
      const [lb] = l.brackets;
      const frameAnchor = {
        x: lb.x - f.params.bracketWidth / 2,
        y: lb.y1 - Math.min(40, (lb.y1 - lb.y0) / 4),
      };
      return {
        feature: f,
        origin,
        anchor: frameAnchor,
        shape: [],
        extras: liftFrameGeometry(f, size),
      };
    }
    return {
      feature: f,
      origin,
      anchor,
      shape: transformPath(local, t),
      extras: cs ? [{ path: transformPath(cs, t), kind: 'countersink' as const }] : [],
    };
  });
}

export const FEATURE_LABEL: Record<FeatureKind, string> = {
  hole: '圆孔',
  slot: '腰型槽',
  rectCut: '矩形槽',
  trapezoid: '梯形槽',
  channel: '线槽',
  batten: '加强筋',
  liftFrame: '升降桌架',
  reference: '参考物',
};

const SIDE_TEXT: Record<Side, string> = { front: '前', back: '后', left: '左', right: '右' };

/** 特征尺寸说明文字，如 “4×Ø8 沉头Ø16 深10” */
export function featureCallout(f: Feature): string {
  let s: string;
  const edge = edgeOf(f);
  const at = edge ? `${SIDE_TEXT[edge]}沿` : '';
  switch (f.kind) {
    case 'hole':
      s = `Ø${f.params.diameter}`;
      if (f.params.countersink) s += ` 沉头Ø${f.params.countersink.diameter}`;
      break;
    case 'slot':
      s = edge
        ? `${at}腰型槽 宽${f.params.width} 深${f.params.length}`
        : `腰型槽 ${f.params.length}×${f.params.width}`;
      break;
    case 'rectCut':
      s = edge
        ? `${at}缺口 宽${f.params.width} 深${f.params.height}`
        : `${f.params.width}×${f.params.height}`;
      if (f.params.cornerRadius > 0) s += ` R${f.params.cornerRadius}`;
      break;
    case 'trapezoid':
      s = edge
        ? `${at}梯形槽 口${f.params.width1}/内${f.params.width2} 深${f.params.height}`
        : `梯形槽 ${f.params.width1}/${f.params.width2}×${f.params.height}`;
      break;
    case 'channel':
      s = `线槽 ${f.params.length}×${f.params.width}`;
      break;
    case 'batten':
      s = `加强筋 ${f.params.length}×${f.params.width}`;
      break;
    case 'liftFrame':
      s = `升降桌架 支架${f.params.bracketLength}×${f.params.bracketWidth}`;
      break;
    case 'reference': {
      const p = f.params;
      s =
        p.shape === 'circle'
          ? `Ø${p.diameter}`
          : p.shape === 'rect'
            ? `${p.width}×${p.height}${p.cornerRadius > 0 ? ` R${p.cornerRadius}` : ''}`
            : `自定义形状 ${p.points.length} 个顶点`;
      s = `参考 ${s}`;
      break;
    }
  }
  const n = instanceCount(f);
  if (n > 1) s = `${n}×${s}`;
  if (f.kind === 'liftFrame' || f.kind === 'batten' || f.kind === 'reference') return s;
  if (f.face === 'through') s += ' 通';
  else s += ` 深${f.depth ?? 0}`;
  return s;
}

export function instanceCount(f: Feature): number {
  if (f.kind === 'liftFrame') return 1;
  const n = f.array
    ? Math.max(1, Math.floor(f.array.countX)) * Math.max(1, Math.floor(f.array.countY))
    : 1;
  // 对称加强筋落在中线上时只有一条，这里按两条计（中线上放对称筋没有意义）
  return f.kind === 'batten' && f.params.symmetric ? n * 2 : n;
}

let seq = 0;
export function newId(): string {
  seq += 1;
  return `f${Date.now().toString(36)}${seq.toString(36)}`;
}

/** 新建各类特征的默认值 */
export function createFeature(kind: FeatureKind, size: Size): Feature {
  const base = {
    id: newId(),
    face: 'through' as const,
    depth: 10 as Mm,
    placement: {
      x: { from: 'left' as const, offset: Math.round(size.width / 4) },
      y: { from: 'back' as const, offset: 60 },
      rotation: 0,
    },
  };
  const centered = { ...base.placement, x: { from: 'center' as const, offset: 0 } };
  switch (kind) {
    case 'hole':
      return { ...base, kind, params: { diameter: 60 } };
    case 'slot':
      return { ...base, kind, params: { length: 80, width: 30 } };
    case 'rectCut':
      return { ...base, kind, params: { width: 200, height: 80, cornerRadius: 10 } };
    case 'trapezoid':
      return {
        ...base,
        kind,
        edge: 'back',
        placement: centered,
        params: { width1: 160, width2: 100, height: 60 },
      };
    case 'channel':
      return {
        ...base,
        kind,
        face: 'bottom',
        placement: centered,
        params: { length: Math.round(size.width * 0.6), width: 20 },
      };
    case 'batten':
      return {
        ...base,
        kind,
        face: 'bottom',
        placement: {
          ...base.placement,
          x: { from: 'left', offset: Math.round(size.width / 5) },
          y: { from: 'center', offset: 0 },
        },
        params: {
          direction: 'y',
          length: Math.max(50, Math.round((size.depth * 0.8) / 10) * 10),
          width: 40,
          symmetric: true,
        },
      };
    case 'liftFrame':
      return { ...base, kind, face: 'bottom', depth: 15, params: defaultLiftFrame(size) };
    case 'reference':
      return {
        ...base,
        kind,
        face: 'top',
        // 参考物不用加工，默认不标尺寸，需要时在面板里恢复
        hideDims: true,
        color: '#2563eb',
        placement: { ...centered, y: { from: 'back', offset: 150 } },
        params: {
          shape: 'rect',
          width: 300,
          height: 220,
          cornerRadius: 10,
          diameter: 250,
          points: [
            { x: -150, y: -110 },
            { x: 150, y: -110 },
            { x: 150, y: 110 },
            { x: -150, y: 110 },
          ],
        },
      };
  }
}
