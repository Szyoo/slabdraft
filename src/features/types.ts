import type { FeatureBase, Mm, Side } from '../model/types';

/** 圆孔：走线孔、安装孔、沉头孔；沉头开在 countersink.side 面（默认正面） */
export type HoleFeature = FeatureBase<
  'hole',
  { diameter: Mm; countersink?: { diameter: Mm; angle: number; side?: 'top' | 'bottom' } }
>;
/** 腰形槽 / 长圆孔 */
export type SlotFeature = FeatureBase<'slot', { length: Mm; width: Mm }>;
/** 矩形槽，可带圆角 */
export type RectCutFeature = FeatureBase<'rectCut', { width: Mm; height: Mm; cornerRadius: Mm }>;
/** 长条线槽 */
export type ChannelFeature = FeatureBase<'channel', { length: Mm; width: Mm }>;
/**
 * 边缘缺口：从 side 边向内切入 depth，沿边宽 width，内角圆角 cornerRadius。
 * 定位只用沿边方向的坐标（前/后边用 x，左/右边用 y）；放在角上即成 L 型缺口。
 */
export type NotchFeature = FeatureBase<
  'notch',
  { side: Side; width: Mm; depth: Mm; cornerRadius: Mm }
>;

export type Feature = HoleFeature | SlotFeature | RectCutFeature | ChannelFeature | NotchFeature;
export type FeatureKind = Feature['kind'];
