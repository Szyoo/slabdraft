import { DOCUMENT_VERSION, type SlabDocument } from './document';
import type { Side } from './types';

interface LegacyNotch {
  kind: 'notch';
  params: { side: Side; width: number; depth: number; cornerRadius: number };
  [key: string]: unknown;
}

/** 把旧版本文件升级到当前版本；无法识别时抛错 */
export function migrateDocument(data: unknown): SlabDocument {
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
  if (d.version !== DOCUMENT_VERSION) throw new Error(`不支持的文件版本：${String(d.version)}`);
  if (!d.outline || !d.corners || !d.edges || !Array.isArray(d.features) || !d.title) {
    throw new Error('文件缺少必要字段');
  }
  return { ...d, dimensions: Array.isArray(d.dimensions) ? d.dimensions : [] } as SlabDocument;
}
