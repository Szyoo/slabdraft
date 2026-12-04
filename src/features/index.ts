import type { FeatureBase, Mm } from '../model/types';

/** 圆孔：走线孔、安装孔、沉头孔 */
export type HoleFeature = FeatureBase<
  'hole',
  { diameter: Mm; countersink?: { diameter: Mm; angle: number } }
>;
/** 腰形槽 / 长圆孔 */
export type SlotFeature = FeatureBase<'slot', { length: Mm; width: Mm }>;
/** 矩形槽，可带圆角 */
export type RectCutFeature = FeatureBase<'rectCut', { width: Mm; height: Mm; cornerRadius: Mm }>;
/** 长条线槽 */
export type ChannelFeature = FeatureBase<'channel', { length: Mm; width: Mm }>;
/** 边缘缺口（U 型 / L 型） */
export type NotchFeature = FeatureBase<
  'notch',
  { shape: 'u' | 'l'; width: Mm; depth: Mm; cornerRadius: Mm }
>;

export type Feature = HoleFeature | SlotFeature | RectCutFeature | ChannelFeature | NotchFeature;
export type FeatureKind = Feature['kind'];
