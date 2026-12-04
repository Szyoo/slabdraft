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
      params.sideInset = leg.placement?.x?.offset ?? params.sideInset;
      return [{ ...(f as object), kind: 'liftFrame', face: 'bottom', depth: 15, params }];
    });
    d.version = 3;
  }
  if (d.version !== 3) throw new Error(`不支持的文件版本：${String(d.version)}`);
  delete d.version;
  return normalizeBoard(d);
}

function normalizeBoard(d: Record<string, unknown>): Board {
  if (!d.outline || !d.corners || !d.edges || !Array.isArray(d.features) || !d.title) {
    throw new Error('文件缺少必要字段');
  }
  const size = outlineSize(d as unknown as Board);
  // 旧文件的升降桌架缺少新加的参数时补上默认值
  const features = (d.features as Array<Record<string, unknown>>).map((f) =>
    f?.kind === 'liftFrame'
      ? { ...f, params: { ...defaultLiftFrame(size), ...(f.params as object) } }
      : f,
  );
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
