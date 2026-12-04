import type { FeatureBase, Mm } from '../model/types';

/** 圆孔：走线孔、安装孔、沉头孔；沉头开在 countersink.side 面（默认正面） */
export type HoleFeature = FeatureBase<
  'hole',
  { diameter: Mm; countersink?: { diameter: Mm; angle: number; side?: 'top' | 'bottom' } }
>;
/**
 * 腰型槽（胶囊形）。板内：length 沿局部 x、width 沿局部 y。
 * 桌沿：width 为沿边开口宽，length 为向内切入深，内端为半圆。
 */
export type SlotFeature = FeatureBase<'slot', { length: Mm; width: Mm }>;
/** 矩形槽，可带圆角。桌沿：width 沿边，height 向内，仅内侧两角倒圆 */
export type RectCutFeature = FeatureBase<'rectCut', { width: Mm; height: Mm; cornerRadius: Mm }>;
/**
 * 梯形槽。板内：width1 为局部 -y 一侧（转角 0 时靠前）的底边，width2 为另一侧。
 * 桌沿：width1 为桌沿处开口宽，width2 为板内一侧宽，height 为切入深。
 */
export type TrapezoidFeature = FeatureBase<'trapezoid', { width1: Mm; width2: Mm; height: Mm }>;
/** 长条线槽 */
export type ChannelFeature = FeatureBase<'channel', { length: Mm; width: Mm }>;
/**
 * 燕尾槽（穿带 / 加强筋）：开在反面，沿 direction 方向贯穿或在两端止住。
 * 槽口窄（openWidth）、槽底宽（baseWidth），槽深取 depth。
 * stopStart / stopEnd 为槽两端到左/前边、右/后边的距离，0 表示通到板边。
 * 定位只取横截方向的坐标。battenHeight 为加强筋露出板底的高度，0 表示不画筋。
 */
export type DovetailFeature = FeatureBase<
  'dovetail',
  {
    direction: 'x' | 'y';
    openWidth: Mm;
    baseWidth: Mm;
    stopStart: Mm;
    stopEnd: Mm;
    battenHeight: Mm;
  }
>;
/**
 * 桌腿位置：只在反面视图用双点划线标出脚的落位。
 * layout 为 corners 时按定位点向四角对称布置 4 条腿。
 */
export type LegFeature = FeatureBase<
  'leg',
  { shape: 'rect' | 'round'; sizeX: Mm; sizeY: Mm; layout: 'corners' | 'single' }
>;

export type Feature =
  | HoleFeature
  | SlotFeature
  | RectCutFeature
  | TrapezoidFeature
  | ChannelFeature
  | DovetailFeature
  | LegFeature;
export type FeatureKind = Feature['kind'];

/** 可以开在桌沿的特征 */
export const EDGE_CAPABLE: ReadonlySet<FeatureKind> = new Set(['slot', 'rectCut', 'trapezoid']);
