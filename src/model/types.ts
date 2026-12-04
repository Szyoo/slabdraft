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
  | { kind: 'bevel'; angle: number; depth: Mm }
  | { kind: 'knife'; angle: number }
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
  face: Face;
  /** 盲槽深度；贯穿时忽略 */
  depth?: Mm;
  placement: Placement;
  array?: ArrayPattern;
  params: P;
}

/** 手动标注 */
export interface ManualDimension {
  id: string;
  view: 'top' | 'bottom' | 'section';
  from: { x: Mm; y: Mm };
  to: { x: Mm; y: Mm };
  offset: Mm;
  text?: string;
}

export interface TitleBlock {
  name: string;
  material: string;
  quantity: number;
  date: string;
  note: string;
  paper: 'A4' | 'A3';
}
