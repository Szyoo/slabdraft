import { defaultLiftFrame } from '../features/liftFrame';
import { outlineSize } from '../geometry/outline';
import { type Board, boardId, DOCUMENT_VERSION, type Project } from './document';
import type { Side } from './types';

interface LegacyNotch {
  kind: 'notch';
  params: { side: Side; width: number; depth: number; cornerRadius: number };
  [key: string]: unknown;
}

/** 单块桌板文件（v1–v3）升级为 v3 结构 */
function migrateLegacyBoard(data: unknown): Board {
  if (!data || typeof data !== 'object') throw new Error('文件内容为空');
  const d = data as Record<string, unknown>;
  if (d.version === 1) {
    // v1 的“边缘缺口”并入矩形槽的桌沿模式
    const features = Array.isArray(d.features) ? d.features : [];
    d.features = features.map((f: unknown) => {
      const n = f as LegacyNotch;
      if (n?.kind !== 'notch') return f;
      const { side, width, depth, cornerRadius } = n.params;
      return {
        ...n,
        kind: 'rectCut',
        edge: side,
        params: { width, height: depth, cornerRadius },
      };
    });
    d.version = 2;
  }
  if (d.version === 2) {
    // v2 的普通桌腿改为升降桌架，沿用到侧边的距离
    const size = outlineSize(d as unknown as Board);
    const features = Array.isArray(d.features) ? d.features : [];
    let hasFrame = false;
    d.features = features.flatMap((f: unknown) => {
      const leg = f as { kind?: string; placement?: { x?: { offset?: number } } };
      if (leg?.kind !== 'leg') return [f];
      if (hasFrame) return [];
      hasFrame = true;
      const params = defaultLiftFrame(size);
      const inset = leg.placement?.x?.offset;
      if (inset !== undefined) params.span = size.width - 2 * inset;
      return [{ ...(f as object), kind: 'liftFrame', face: 'bottom', depth: 15, params }];
    });
    d.version = 3;
  }
  if (d.version !== 3) throw new Error(`不支持的文件版本：${String(d.version)}`);
  delete d.version;
  return normalizeBoard(d);
}

/** 旧的燕尾槽：按两端止位换算成加强筋的长度与中心位置，宽取槽底宽 */
function dovetailToBatten(f: Record<string, unknown>, size: { width: number; depth: number }) {
  const p = (f.params ?? {}) as {
    direction?: 'x' | 'y';
    baseWidth?: number;
    stopStart?: number;
    stopEnd?: number;
  };
  const direction = p.direction === 'x' ? 'x' : 'y';
  const len = direction === 'y' ? size.depth : size.width;
  const s0 = Math.max(0, p.stopStart ?? 0);
  const s1 = len - Math.max(0, p.stopEnd ?? 0);
  const placement = (f.placement ?? {}) as Record<string, unknown>;
  const along = { from: direction === 'y' ? 'front' : 'left', offset: (s0 + s1) / 2 };
  return {
    ...f,
    kind: 'batten',
    face: 'bottom',
    edge: undefined,
    placement: { ...placement, [direction]: along, rotation: 0 },
    params: { direction, length: Math.max(1, s1 - s0), width: p.baseWidth ?? 40 },
  };
}

function normalizeBoard(d: Record<string, unknown>): Board {
  if (!d.outline || !d.corners || !d.edges || !Array.isArray(d.features) || !d.title) {
    throw new Error('文件缺少必要字段');
  }
  const size = outlineSize(d as unknown as Board);
  // 旧文件的升降桌架缺少新加的参数时补上默认值；燕尾槽改为只记长宽位置的加强筋
  const features = (d.features as Array<Record<string, unknown>>).map((f) => {
    if (f?.kind === 'liftFrame') {
      // 旧版用支架距左右边定位，换算成中心距
      const { sideInset, ...rest } = (f.params ?? {}) as Record<string, unknown>;
      const params: Record<string, unknown> = { ...defaultLiftFrame(size), ...rest };
      if (rest.span === undefined && typeof sideInset === 'number') {
        params.span = size.width - 2 * sideInset;
      }
      return { ...f, params };
    }
    if (f?.kind === 'dovetail') return dovetailToBatten(f, size);
    return f;
  });
  return {
    ...d,
    features,
    id: typeof d.id === 'string' ? d.id : boardId(),
    dimensions: Array.isArray(d.dimensions) ? d.dimensions : [],
    showBottom: d.showBottom !== false,
  } as unknown as Board;
}

/** 读取项目数据并升级到当前版本；v3 及以前是单块桌板，包成只有一块的项目 */
export function migrateProject(data: unknown): Project {
  if (!data || typeof data !== 'object') throw new Error('文件内容为空');
  const d = data as Record<string, unknown>;
  if (typeof d.version === 'number' && d.version < DOCUMENT_VERSION) {
    return { version: DOCUMENT_VERSION, boards: [migrateLegacyBoard(d)] };
  }
  if (d.version !== DOCUMENT_VERSION) throw new Error(`不支持的文件版本：${String(d.version)}`);
  if (!Array.isArray(d.boards) || d.boards.length === 0) throw new Error('文件里没有桌板');
  return {
    version: DOCUMENT_VERSION,
    boards: d.boards.map((b) => normalizeBoard(b as Record<string, unknown>)),
  };
}
