import type { Feature } from '../features';
import type { Corner, EdgeProfile, ManualDimension, Mm, Outline, Side, TitleBlock } from './types';

export const DOCUMENT_VERSION = 2;

/** 一张图纸的全部数据：视图、标注都由它推导 */
export interface SlabDocument {
  version: typeof DOCUMENT_VERSION;
  outline: Outline;
  thickness: Mm;
  /** 仅矩形类外形有效，顺序：左前、右前、右后、左后 */
  corners: [Corner, Corner, Corner, Corner];
  edges: Record<Side, EdgeProfile>;
  features: Feature[];
  dimensions: ManualDimension[];
  title: TitleBlock;
}

export function createDocument(): SlabDocument {
  return {
    version: DOCUMENT_VERSION,
    outline: { kind: 'rect', width: 1400, depth: 700 },
    thickness: 25,
    corners: [{ kind: 'square' }, { kind: 'square' }, { kind: 'square' }, { kind: 'square' }],
    edges: {
      left: { kind: 'straight' },
      right: { kind: 'straight' },
      front: { kind: 'straight' },
      back: { kind: 'straight' },
    },
    features: [],
    dimensions: [],
    title: { name: '', material: '', quantity: 1, date: '', note: '', paper: 'A4' },
  };
}
