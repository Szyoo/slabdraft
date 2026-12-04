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
import { EDGE_CAPABLE, type Feature, type FeatureKind } from './types';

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

/** 定位用到的坐标轴：桌沿特征只取沿边方向，燕尾槽只取横截方向 */
export function placementAxes(f: Feature): { x: boolean; y: boolean } {
  const edge = edgeOf(f);
  if (edge)
    return { x: edge === 'front' || edge === 'back', y: edge === 'left' || edge === 'right' };
  if (f.kind === 'dovetail')
    return { x: f.params.direction === 'y', y: f.params.direction === 'x' };
  return { x: true, y: true };
}

const EDGE_ROTATION: Record<Side, number> = { front: 0, right: 90, back: 180, left: -90 };

/** 燕尾槽沿走向的起止坐标 */
export function dovetailSpan(f: Feature & { kind: 'dovetail' }, size: Size): [Mm, Mm] {
  const len = f.params.direction === 'y' ? size.depth : size.width;
  return [Math.max(0, f.params.stopStart), len - Math.max(0, f.params.stopEnd)];
}

/** 未展开阵列时的参考点 */
function baseOrigin(f: Feature, size: Size): Point {
  const c = resolvePlacement(f.placement, size);
  const edge = edgeOf(f);
  if (edge === 'front') return { x: c.x, y: 0 };
  if (edge === 'back') return { x: c.x, y: size.depth };
  if (edge === 'left') return { x: 0, y: c.y };
  if (edge === 'right') return { x: size.width, y: c.y };
  if (f.kind === 'dovetail') {
    const [a, b] = dovetailSpan(f, size);
    const mid = (a + b) / 2;
    return f.params.direction === 'y' ? { x: c.x, y: mid } : { x: mid, y: c.y };
  }
  return c;
}

/** 阵列展开后每个实例的参考点 */
export function instanceOrigins(f: Feature, size: Size): Point[] {
  const base = baseOrigin(f, size);
  if (f.kind === 'leg' && f.params.layout === 'corners') {
    // 按定位点向四角对称：左前、右前、右后、左后
    const x2 = size.width - base.x;
    const y2 = size.depth - base.y;
    return [base, { x: x2, y: base.y }, { x: x2, y: y2 }, { x: base.x, y: y2 }];
  }
  const a = f.array;
  if (!a) return [base];
  const nx = Math.max(1, Math.floor(a.countX));
  const ny = Math.max(1, Math.floor(a.countY));
  const out: Point[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      out.push({ x: base.x + i * a.pitchX, y: base.y + j * a.pitchY });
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
    case 'leg':
      return f.params.shape === 'round'
        ? circle(f.params.sizeX / 2)
        : roundedRect(f.params.sizeX, f.params.sizeY, 0);
    case 'dovetail':
      // 燕尾槽按跨度单独生成，见 dovetailInstance
      return [];
  }
}

export function rotationOf(f: Feature): number {
  const edge = edgeOf(f);
  if (edge) return EDGE_ROTATION[edge];
  if (f.kind === 'dovetail' || f.kind === 'leg' || f.kind === 'hole') return 0;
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
    case 'leg':
      return f.params.shape === 'round'
        ? { x: (f.params.sizeX / 2) * Math.SQRT1_2, y: (f.params.sizeX / 2) * Math.SQRT1_2 }
        : { x: f.params.sizeX / 2, y: f.params.sizeY / 2 };
    case 'dovetail':
      return f.params.direction === 'y'
        ? { x: f.params.openWidth / 2, y: 0 }
        : { x: 0, y: f.params.openWidth / 2 };
  }
}

/** 附加线：沉头外圈、燕尾槽底边 */
export interface FeatureExtra {
  path: Path;
  kind: 'countersink' | 'dovetailBase';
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

function dovetailGeometry(f: Feature & { kind: 'dovetail' }, origin: Point, size: Size) {
  const [a, b] = dovetailSpan(f, size);
  const len = Math.max(0, b - a);
  const { openWidth, baseWidth, direction } = f.params;
  const t = compose(translation(origin.x, origin.y), rotation(direction === 'y' ? 90 : 0));
  const shape = transformPath(roundedRect(len, openWidth, 0), t);
  const extras: FeatureExtra[] = [-1, 1].map((s) => ({
    kind: 'dovetailBase',
    path: transformPath(
      polyline([
        { x: -len / 2, y: (s * baseWidth) / 2 },
        { x: len / 2, y: (s * baseWidth) / 2 },
      ]),
      t,
    ),
  }));
  return { shape, extras };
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
    if (f.kind === 'dovetail') {
      return { feature: f, origin, anchor, ...dovetailGeometry(f, origin, size) };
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
  dovetail: '燕尾槽',
  leg: '桌腿',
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
    case 'dovetail':
      s = `燕尾槽 口${f.params.openWidth}/底${f.params.baseWidth}`;
      break;
    case 'leg':
      s =
        f.params.shape === 'round'
          ? `桌腿 Ø${f.params.sizeX}`
          : `桌腿 ${f.params.sizeX}×${f.params.sizeY}`;
      break;
  }
  const n = instanceCount(f);
  if (n > 1) s = `${n}×${s}`;
  if (f.kind === 'leg') return s;
  if (f.face === 'through') s += ' 通';
  else s += ` 深${f.depth ?? 0}`;
  return s;
}

export function instanceCount(f: Feature): number {
  if (f.kind === 'leg' && f.params.layout === 'corners') return 4;
  if (!f.array) return 1;
  return Math.max(1, Math.floor(f.array.countX)) * Math.max(1, Math.floor(f.array.countY));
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
    case 'dovetail':
      return {
        ...base,
        kind,
        face: 'bottom',
        depth: 8,
        placement: { ...base.placement, x: { from: 'left', offset: Math.round(size.width / 5) } },
        params: {
          direction: 'y',
          openWidth: 30,
          baseWidth: 40,
          stopStart: 30,
          stopEnd: 0,
          battenHeight: 25,
        },
      };
    case 'leg':
      return {
        ...base,
        kind,
        face: 'bottom',
        depth: 0,
        placement: {
          x: { from: 'left', offset: 80 },
          y: { from: 'front', offset: 80 },
          rotation: 0,
        },
        params: { shape: 'rect', sizeX: 60, sizeY: 60, layout: 'corners' },
      };
  }
}
