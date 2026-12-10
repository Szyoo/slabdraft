import type { Feature } from '../features';
import type {
  Corner,
  DimStyle,
  EdgeProfile,
  ManualDimension,
  Mm,
  Outline,
  Side,
  TitleBlock,
} from './types';

export const DOCUMENT_VERSION = 4;

/** 一块桌板：外形、加工与标题栏，对应一张图纸 */
export interface Board {
  id: string;
  outline: Outline;
  thickness: Mm;
  /** 仅矩形类外形有效，顺序：左前、右前、右后、左后 */
  corners: [Corner, Corner, Corner, Corner];
  edges: Record<Side, EdgeProfile>;
  features: Feature[];
  dimensions: ManualDimension[];
  title: TitleBlock;
  /** 图纸上是否画反面视图 */
  showBottom: boolean;
  /** 图上删除的自带尺寸（按尺寸标识） */
  hiddenDims?: string[];
  /** 单道自带尺寸的位置：out 板外，a 贴着上方 / 左侧，b 贴着下方 / 右侧 */
  dimNear?: Record<string, 'out' | 'a' | 'b'>;
  /** 单道自带尺寸拖到的尺寸线位置（视图坐标） */
  dimAt?: Record<string, number>;
  /** 从连续尺寸里拆出来单独排的自带尺寸（按尺寸标识） */
  dimSolo?: string[];
  /** 尺寸线（含引出线）统一的线型、颜色、粗细 */
  dimStyle?: DimStyle;
  /** 拖动过的引出文字：拐点位置（视图坐标），按“视图/标识” */
  calloutAt?: Record<string, { x: number; y: number }>;
}

/** 项目文件：一组桌板 */
export interface Project {
  version: typeof DOCUMENT_VERSION;
  boards: Board[];
}

let seq = 0;
export function boardId(): string {
  seq += 1;
  return `b${Date.now().toString(36)}${seq.toString(36)}`;
}

export function createBoard(): Board {
  return {
    id: boardId(),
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
    showBottom: true,
  };
}

export function createProject(): Project {
  return { version: DOCUMENT_VERSION, boards: [createBoard()] };
}

/** 桌板显示名：标题栏名称，未填时按序号 */
export function boardName(b: Board, index: number): string {
  return b.title.name.trim() || `桌板 ${index + 1}`;
}
