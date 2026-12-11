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
      // 旧桌腿中心距左右边 inset，换算为支架外沿距
      if (inset !== undefined) params.span = size.width - 2 * inset + params.bracketWidth;
      return [{ ...(f as object), kind: 'liftFrame', face: 'bottom', depth: 15, params }];
    });
    d.version = 3;
  }
  if (d.version !== 3) throw new Error(`不支持的文件版本：${String(d.version)}`);
  delete d.version;
  return normalizeBoard(d);
}

/**
 * 旧版升降桌架参数：中心距（或支架距左右边）定位、孔在支架中心线上等距排布。
 * 换算为外沿距、孔线距外沿、对称孔距；新版整体居中，前后位置不再单独设置
 */
function upgradeLiftFrame(raw: unknown, size: { width: number; depth: number }) {
  const old = (raw ?? {}) as Record<string, unknown>;
  const num = (k: string) => (typeof old[k] === 'number' ? (old[k] as number) : undefined);
  const base = defaultLiftFrame(size);
  if (num('holeLineInset') !== undefined) return { ...base, ...old };
  const w = num('bracketWidth') ?? base.bracketWidth;
  const inset = num('sideInset');
  const centerSpan = num('span') ?? (inset !== undefined ? size.width - 2 * inset : undefined);
  const n = Math.max(0, Math.floor(num('holeCount') ?? 0));
  const pitch = num('holePitch') ?? 0;
  const holeSpacings: number[] = [];
  for (let i = 0; i < Math.floor(n / 2); i++) holeSpacings.push((n - 1 - 2 * i) * pitch);
  if (n % 2 === 1) holeSpacings.push(0);
  const {
    sideInset: _a,
    frontGap: _b,
    columnOffset: _c,
    holeCount: _d,
    holePitch: _e,
    ...rest
  } = old;
  return {
    ...base,
    ...rest,
    bracketWidth: w,
    span: centerSpan !== undefined ? centerSpan + w : base.span,
    spanMin: (num('spanMin') ?? base.spanMin - w) + w,
    spanMax: (num('spanMax') ?? base.spanMax - w) + w,
    // 旧版孔在支架中心线上，横梁孔也从支架中心量
    holeLineInset: w / 2,
    holeSpacings: n > 0 ? holeSpacings : base.holeSpacings,
  };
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
    params: { direction, length: Math.max(1, s1 - s0), width: p.baseWidth ?? 40, symmetric: false },
  };
}

function normalizeBoard(d: Record<string, unknown>): Board {
  if (!d.outline || !d.corners || !d.edges || !Array.isArray(d.features) || !d.title) {
    throw new Error('文件缺少必要字段');
  }
  const size = outlineSize(d as unknown as Board);
  // 旧文件的升降桌架缺少新加的参数时补上默认值；燕尾槽改为只记长宽位置的加强筋
  const features = (d.features as Array<Record<string, unknown>>).map((f) => {
    if (f?.kind === 'liftFrame') return { ...f, params: upgradeLiftFrame(f.params, size) };
    if (f?.kind === 'dovetail') return dovetailToBatten(f, size);
    // 曾因面板没切换过来，参考物上误写了沉头参数
    if (f?.kind === 'reference' && (f.params as Record<string, unknown>)?.countersink) {
      const { countersink: _, ...params } = f.params as Record<string, unknown>;
      return { ...f, params };
    }
    if (f?.kind === 'batten') {
      return { ...f, params: { symmetric: false, ...(f.params as object) } };
    }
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
