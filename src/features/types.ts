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
 * 加强筋：装在板底的长条，只关心长、宽与位置。
 * direction 为长度方向，定位取中心（默认前后居中）；
 * symmetric 时按板宽中线左右对称各一条，改一条两条同步。
 */
export type BattenFeature = FeatureBase<
  'batten',
  {
    direction: 'x' | 'y';
    length: Mm;
    width: Mm;
    symmetric: boolean;
  }
>;
/**
 * 升降桌架（双立柱）：只在反面视图标出两侧支架、立柱、横梁的落位与螺丝孔。
 * 两侧支架沿前后方向，整体在板上居中、前后左右对称；螺丝孔只标位置，孔径、孔深由安装方按所用螺丝定（holeDiameter 等仅用于画图）。
 */
export interface LiftFrameParams {
  /** 选定的两侧支架外沿距（在横梁可调范围内取一个值）；整个桌架在板上居中，前后左右对称 */
  span: Mm;
  /** 横梁可调范围（两侧支架外沿距） */
  spanMin: Mm;
  spanMax: Mm;
  /** 侧支架总长（前后）与宽（左右） */
  bracketLength: Mm;
  bracketWidth: Mm;
  /** 支架螺丝孔所在直线到支架外沿的距离 */
  holeLineInset: Mm;
  /** 支架螺丝孔：以支架中点为中心成对对称排布，每项为一对孔的间距，0 表示中点单孔 */
  holeSpacings: Mm[];
  holeDiameter: Mm;
  /** 立柱截面，立柱在支架中点 */
  columnShape: 'rect' | 'round';
  columnX: Mm;
  columnY: Mm;
  /** 横梁：连接两立柱，宽 beamWidth，在板深中线上 */
  beam: boolean;
  beamWidth: Mm;
  /**
   * 横梁螺丝孔：横梁可伸缩，左右各一组，分别从该侧支架孔线向内量 beamHoleOffset；
   * 每组 beamHoleCount 个沿前后方向等距 beamHolePitch，以横梁中线居中，0 个表示不画
   */
  beamHoleCount: number;
  beamHoleOffset: Mm;
  beamHolePitch: Mm;
  beamHoleDiameter: Mm;
}
export type LiftFrameFeature = FeatureBase<'liftFrame', LiftFrameParams>;

/**
 * 参考物：不加工，只把放在板上（或装在板下）的东西的占地范围画出来，
 * 比如显示器支架底座，用来看会不会和开孔、开槽、桌架互相干涉。
 * 以定位点为中心；自定义形状的顶点坐标相对定位点（x 向右、y 向后），随转角一起转。
 */
export interface ReferenceParams {
  shape: 'rect' | 'circle' | 'polygon';
  width: Mm;
  height: Mm;
  cornerRadius: Mm;
  diameter: Mm;
  points: Array<{ x: Mm; y: Mm }>;
}
export type ReferenceFeature = FeatureBase<'reference', ReferenceParams>;

export type Feature =
  | HoleFeature
  | SlotFeature
  | RectCutFeature
  | TrapezoidFeature
  | ChannelFeature
  | BattenFeature
  | LiftFrameFeature
  | ReferenceFeature;
export type FeatureKind = Feature['kind'];

/** 可以开在桌沿的特征 */
export const EDGE_CAPABLE: ReadonlySet<FeatureKind> = new Set(['slot', 'rectCut', 'trapezoid']);
