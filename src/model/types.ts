/** 单位统一为毫米 */
export type Mm = number;

/** 特征所在面：正面、反面、贯穿 */
export type Face = 'top' | 'bottom' | 'through';

export type Side = 'left' | 'right' | 'front' | 'back';

/** 角部处理 */
export type Corner = { kind: 'square' } | { kind: 'radius'; r: Mm } | { kind: 'chamfer'; c: Mm };

/** 边缘加工剖面 */
export type EdgeProfile =
  | { kind: 'straight' }
  | { kind: 'roundTop'; r: Mm }
  | { kind: 'roundBoth'; r: Mm }
  /** 上沿斜边：竖直方向切去 depth，斜面与板面夹角 angle（度） */
  | { kind: 'bevel'; angle: number; depth: Mm }
  /** 刀口：边缘只留 edge 厚，下方以 angle（度，与板面夹角）斜切回去 */
  | { kind: 'knife'; angle: number; edge: Mm }
  | { kind: 'banding'; thickness: Mm };

export type Outline =
  | { kind: 'rect'; width: Mm; depth: Mm }
  | { kind: 'circle'; diameter: Mm }
  | { kind: 'ellipse'; width: Mm; depth: Mm }
  | { kind: 'stadium'; width: Mm; depth: Mm };

/** 特征定位：相对某条边的距离，或居中 */
export interface Placement {
  x: { from: 'left' | 'right' | 'center'; offset: Mm };
  y: { from: 'front' | 'back' | 'center'; offset: Mm };
  rotation: number;
}

/** 阵列：沿 X / Y 方向重复 */
export interface ArrayPattern {
  countX: number;
  countY: number;
  pitchX: Mm;
  pitchY: Mm;
}

/** 特征通用字段，具体参数由 features/ 中各类型定义 */
export interface FeatureBase<K extends string, P> {
  id: string;
  kind: K;
  label?: string;
  /** 图上线条颜色（#rrggbb），不设为黑色 */
  color?: string;
  /** 自带尺寸标在视图左侧还是右侧；不设按定位参考边（桌架默认左侧） */
  dimSide?: 'left' | 'right';
  /** 图上不标这个部件的自带尺寸 */
  hideDims?: boolean;
  /** 这个部件的自带尺寸贴着部件画，不排到板外 */
  dimNear?: boolean;
  /** 图上不画这个部件，连同它的尺寸、引出文字和量到它的自定义尺寸 */
  hidden?: boolean;
  face: Face;
  /**
   * 开在桌沿：参考点落在该边上，形状从边向板内延伸、靠边一侧敞开；
   * 不设则为板内封闭的槽。仅腰型槽、矩形槽、梯形槽支持。
   */
  edge?: Side;
  /** 盲槽深度；贯穿时忽略 */
  depth?: Mm;
  placement: Placement;
  array?: ArrayPattern;
  params: P;
}

/** 手动标注 */
/** 自定义尺寸端点引用的对象上的点或线；线上取 t（0–1）处 */
export interface DimRef {
  key: string;
  t?: number;
}

/**
 * 用户在图上选两个点或线添加的尺寸。a、b 引用对象上的点或线，对象移动后尺寸跟着走；
 * from、to 为添加时的位置（板面坐标），引用的对象删除后留在原位
 */
export interface ManualDimension {
  id: string;
  view: 'top' | 'bottom' | 'section';
  a?: DimRef;
  b?: DimRef;
  from: { x: Mm; y: Mm };
  to: { x: Mm; y: Mm };
  offset: Mm;
  /** 水平（x）或竖直（y）；未设时取两点相差较大的方向 */
  axis?: 'x' | 'y';
  /**
   * 贴着被量的点画在哪一侧：a 为上方 / 左侧，b 为下方 / 右侧（按图上方向）；
   * 不设则排到板外
   */
  near?: 'a' | 'b';
  /** 拖到的尺寸线位置（视图坐标：横向尺寸为 y，竖向为 x），设了就画在这里 */
  at?: number;
  /** 从连续尺寸里拆出来，单独一道 */
  solo?: boolean;
  /** 同组的尺寸画成一串，即使中间拆走了一段不再首尾相接 */
  group?: string;
  text?: string;
}

/** 尺寸线统一样式：线型、颜色、粗细（图纸毫米） */
export interface DimStyle {
  line?: 'solid' | 'dashed' | 'dotted';
  color?: string;
  width?: number;
}

export interface TitleBlock {
  name: string;
  material: string;
  quantity: number;
  date: string;
  note: string;
  paper: 'A4' | 'A3';
}
