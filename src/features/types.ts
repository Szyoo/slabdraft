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
 * 升降桌架（双立柱）：只在反面视图标出两侧上支架、立柱、横梁的落位与支架螺丝孔。
 * 坐标约定：两侧支架沿前后方向，左右对称；螺丝孔深度取 depth。
 */
export interface LiftFrameParams {
  /** 支架中心线到左 / 右边的距离 */
  sideInset: Mm;
  /** 上支架长（前后）与宽（左右） */
  bracketLength: Mm;
  bracketWidth: Mm;
  /** 支架前端到前边的距离 */
  frontGap: Mm;
  /** 立柱截面与位置：columnOffset 为立柱中心到支架前端的距离 */
  columnShape: 'rect' | 'round';
  columnX: Mm;
  columnY: Mm;
  columnOffset: Mm;
  /** 每侧支架的螺丝孔：沿支架中心线、居中等距 */
  holeCount: number;
  holePitch: Mm;
  holeDiameter: Mm;
  /** 横梁：连接两立柱，宽 beamWidth */
  beam: boolean;
  beamWidth: Mm;
  /**
   * 横梁螺丝孔：横梁可伸缩，左右各一组，分别从该侧支架中心线向内量 beamHoleOffset；
   * 每组 beamHoleCount 个沿前后方向（横跨横梁）等距 beamHolePitch，以横梁中线居中，0 个表示不画
   */
  beamHoleCount: number;
  beamHoleOffset: Mm;
  beamHolePitch: Mm;
  beamHoleDiameter: Mm;
  /** 横梁可调范围（两支架中心距） */
  spanMin: Mm;
  spanMax: Mm;
}
export type LiftFrameFeature = FeatureBase<'liftFrame', LiftFrameParams>;

export type Feature =
  | HoleFeature
  | SlotFeature
  | RectCutFeature
  | TrapezoidFeature
  | ChannelFeature
  | DovetailFeature
  | LiftFrameFeature;
export type FeatureKind = Feature['kind'];

/** 可以开在桌沿的特征 */
export const EDGE_CAPABLE: ReadonlySet<FeatureKind> = new Set(['slot', 'rectCut', 'trapezoid']);
