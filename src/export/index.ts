import { jsPDF } from 'jspdf';
import { DOCUMENT_VERSION, type SlabDocument } from '../model/document';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function baseName(doc: SlabDocument): string {
  const name = doc.title.name.trim() || 'slabdraft';
  return name.replace(/[\\/:*?"<>|]/g, '_');
}

export function exportSvg(svg: string, name: string) {
  download(new Blob([svg], { type: 'image/svg+xml' }), `${name}.svg`);
}

/** 把图纸 SVG 栅格化为白底画布；dpi 指图纸上每英寸像素数 */
export async function rasterize(
  svg: string,
  paper: { width: number; height: number },
  dpi: number,
): Promise<HTMLCanvasElement> {
  const pxPerMm = dpi / 25.4;
  const w = Math.round(paper.width * pxPerMm);
  const h = Math.round(paper.height * pxPerMm);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.width = w;
    img.height = h;
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPng(
  svg: string,
  paper: { width: number; height: number },
  name: string,
  dpi = 300,
) {
  const canvas = await rasterize(svg, paper, dpi);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) throw new Error('PNG 生成失败');
  download(blob, `${name}.png`);
}

/**
 * PDF：以 300 dpi 位图嵌入。图纸含中文，jsPDF 内置字体不支持中文，
 * 矢量导出需要嵌入整套中文字体，体积过大，暂用位图保证显示正确。
 */
export async function exportPdf(
  svg: string,
  paper: { width: number; height: number },
  name: string,
) {
  const canvas = await rasterize(svg, paper, 300);
  const landscape = paper.width > paper.height;
  const pdf = new jsPDF({
    orientation: landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [paper.width, paper.height],
  });
  pdf.addImage(canvas, 'PNG', 0, 0, paper.width, paper.height, undefined, 'FAST');
  pdf.save(`${name}.pdf`);
}

export function exportJson(doc: SlabDocument, name: string) {
  download(
    new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }),
    `${name}.slabdraft.json`,
  );
}

/** 读取项目文件，做最基本的结构校验 */
export function parseDocument(text: string): SlabDocument {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
  if (!data || typeof data !== 'object') throw new Error('文件内容为空');
  const d = data as Partial<SlabDocument>;
  if (d.version !== DOCUMENT_VERSION) throw new Error(`不支持的文件版本：${String(d.version)}`);
  if (!d.outline || !d.corners || !d.edges || !Array.isArray(d.features) || !d.title) {
    throw new Error('文件缺少必要字段');
  }
  return { ...d, dimensions: d.dimensions ?? [] } as SlabDocument;
}
