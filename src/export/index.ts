import { jsPDF } from 'jspdf';
import type { Board, Project } from '../model/document';
import { migrateProject } from '../model/migrate';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function baseName(doc: Board): string {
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

/**
 * 按标注倍率取位图分辨率：标注缩小到 1/z 时分辨率提高到 z 倍，放大看仍清楚；
 * 受浏览器画布大小限制（单边 16000、总像素 1 亿），超出时取上限
 */
export function rasterDpi(paper: { width: number; height: number }, zoom = 1): number {
  const want = 300 * Math.max(1, zoom);
  const inW = paper.width / 25.4;
  const inH = paper.height / 25.4;
  const maxBySide = 16000 / Math.max(inW, inH);
  const maxByArea = Math.sqrt(1e8 / (inW * inH));
  return Math.floor(Math.min(want, maxBySide, maxByArea));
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
 * PDF：每块桌板一页，以位图嵌入（300 dpi，标注缩小导出时相应提高）。图纸含中文，jsPDF 内置字体不支持中文，
 * 矢量导出需要嵌入整套中文字体，体积过大，暂用位图保证显示正确。
 */
export async function exportPdf(
  sheets: Array<{ svg: string; paper: { width: number; height: number } }>,
  name: string,
  zoom = 1,
) {
  let pdf: jsPDF | null = null;
  for (const { svg, paper } of sheets) {
    const canvas = await rasterize(svg, paper, rasterDpi(paper, zoom));
    const orientation = paper.width > paper.height ? 'landscape' : 'portrait';
    const format: [number, number] = [paper.width, paper.height];
    if (!pdf) pdf = new jsPDF({ orientation, unit: 'mm', format });
    else pdf.addPage(format, orientation);
    pdf.addImage(canvas, 'PNG', 0, 0, paper.width, paper.height, undefined, 'FAST');
  }
  pdf?.save(`${name}.pdf`);
}

export function exportJson(project: Project, name: string) {
  download(
    new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }),
    `${name}.slabdraft.json`,
  );
}

/** 读取项目文件，旧版本自动升级 */
export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
  return migrateProject(data);
}
