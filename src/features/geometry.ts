import type { Size } from '../geometry/outline';
import {
  circle,
  compose,
  type Path,
  type Point,
  rotation,
  roundedRect,
  stadium,
  transformPath,
  translation,
} from '../geometry/path';
import type { Mm, Placement, Side } from '../model/types';
import type { Feature, FeatureKind, NotchFeature } from './types';

/** 缺口向板外多切出的余量，保证板边被完全切断 */
const NOTCH_OVERSHOOT = 2;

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

/** 缺口的参考点固定在所在边上，只取沿边方向的定位 */
function notchOrigin(f: NotchFeature, size: Size): Point {
  const c = resolvePlacement(f.placement, size);
  switch (f.params.side) {
    case 'front':
      return { x: c.x, y: 0 };
    case 'back':
      return { x: c.x, y: size.depth };
    case 'left':
      return { x: 0, y: c.y };
    case 'right':
      return { x: size.width, y: c.y };
  }
}

const NOTCH_ROTATION: Record<Side, number> = { front: 0, right: 90, back: 180, left: -90 };

/** 阵列展开后每个实例的参考点 */
export function instanceOrigins(f: Feature, size: Size): Point[] {
  const base = f.kind === 'notch' ? notchOrigin(f, size) : resolvePlacement(f.placement, size);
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

/** 特征在局部坐标（参考点为原点、未旋转）下的轮廓 */
export function localShape(f: Feature): Path {
  switch (f.kind) {
    case 'hole':
      return circle(f.params.diameter / 2);
    case 'slot':
      return stadium(f.params.length, f.params.width);
    case 'rectCut':
      return roundedRect(f.params.width, f.params.height, f.params.cornerRadius);
    case 'channel':
      return roundedRect(f.params.length, f.params.width, 0);
    case 'notch': {
      // 局部坐标：板边在 y=0，向内为 +y
      const { width, depth, cornerRadius } = f.params;
      const h = depth + NOTCH_OVERSHOOT;
      const r = Math.min(cornerRadius, width / 2, depth);
      return transformPath(
        roundedRect(width, h, [0, 0, r, r]),
        translation(0, h / 2 - NOTCH_OVERSHOOT),
      );
    }
  }
}

/** 沉头孔外圈（局部坐标） */
export function countersinkShape(f: Feature): Path | null {
  if (f.kind !== 'hole' || !f.params.countersink) return null;
  return circle(f.params.countersink.diameter / 2);
}

export function rotationOf(f: Feature): number {
  return f.kind === 'notch' ? NOTCH_ROTATION[f.params.side] : f.placement.rotation;
}

export interface FeatureInstance {
  feature: Feature;
  origin: Point;
  /** 板面坐标下的轮廓 */
  shape: Path;
  countersink: Path | null;
}

export function featureInstances(f: Feature, size: Size): FeatureInstance[] {
  const local = localShape(f);
  const cs = countersinkShape(f);
  const rot = rotation(rotationOf(f));
  return instanceOrigins(f, size).map((origin) => {
    const t = compose(translation(origin.x, origin.y), rot);
    return {
      feature: f,
      origin,
      shape: transformPath(local, t),
      countersink: cs ? transformPath(cs, t) : null,
    };
  });
}

export const FEATURE_LABEL: Record<FeatureKind, string> = {
  hole: '圆孔',
  slot: '腰形槽',
  rectCut: '矩形槽',
  channel: '线槽',
  notch: '缺口',
};

/** 特征尺寸说明文字，如 “4×Ø8 沉头Ø16 深10” */
export function featureCallout(f: Feature): string {
  let s: string;
  switch (f.kind) {
    case 'hole':
      s = `Ø${f.params.diameter}`;
      if (f.params.countersink) s += ` 沉头Ø${f.params.countersink.diameter}`;
      break;
    case 'slot':
      s = `腰形槽 ${f.params.length}×${f.params.width}`;
      break;
    case 'rectCut':
      s = `${f.params.width}×${f.params.height}`;
      if (f.params.cornerRadius > 0) s += ` R${f.params.cornerRadius}`;
      break;
    case 'channel':
      s = `线槽 ${f.params.length}×${f.params.width}`;
      break;
    case 'notch':
      s = `缺口 ${f.params.width}×${f.params.depth}`;
      if (f.params.cornerRadius > 0) s += ` R${f.params.cornerRadius}`;
      break;
  }
  const n = instanceCount(f);
  if (n > 1) s = `${n}×${s}`;
  if (f.face === 'through') s += ' 通';
  else s += ` 深${f.depth ?? 0}`;
  return s;
}

export function instanceCount(f: Feature): number {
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
  switch (kind) {
    case 'hole':
      return { ...base, kind, params: { diameter: 60 } };
    case 'slot':
      return { ...base, kind, params: { length: 80, width: 30 } };
    case 'rectCut':
      return { ...base, kind, params: { width: 200, height: 80, cornerRadius: 10 } };
    case 'channel':
      return {
        ...base,
        kind,
        face: 'bottom',
        placement: { ...base.placement, x: { from: 'center', offset: 0 } },
        params: { length: Math.round(size.width * 0.6), width: 20 },
      };
    case 'notch':
      return {
        ...base,
        kind,
        placement: { ...base.placement, x: { from: 'center', offset: 0 } },
        params: { side: 'back', width: 120, depth: 50, cornerRadius: 10 },
      };
  }
}
