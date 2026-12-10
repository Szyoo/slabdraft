import { formatMm } from '../dimension';
import { fmt, type Path, toSvgD, transformPath } from '../geometry/path';
import { profileInset, profilePath, profileText } from '../geometry/profile';
import type { Board } from '../model/document';
import type { EdgeProfile, Side, TitleBlock } from '../model/types';
import { buildPlan, drawPlan, type PlanFace, type PlanView, viewMargin } from '../views/plan';
import type { SnapGeom } from '../views/snaps';
import { dimCss, esc, SHEET_STYLE, SvgBuilder, textWidth } from './svg';

export const PAPER: Record<TitleBlock['paper'], { width: number; height: number }> = {
  A4: { width: 297, height: 210 },
  A3: { width: 420, height: 297 },
};

/** 常用缩小比例 1:S */
export const SCALES = [1, 2, 2.5, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100];

const MARGIN = 10;
const TITLE_W = 150;
const TITLE_H = 28;
/** 底部剖面详图与标题栏所在的横带高度 */
const BAND_H = 34;
const VIEW_GAP = 6;

/** 自定义尺寸的吸附目标：图纸坐标下的点或线，key 引用对象上的点或线 */
export interface SheetSnap {
  face: PlanFace;
  key: string;
  geom: SnapGeom;
}

/** 视图在图纸上的位置，用于把图纸坐标换回板面坐标 */
export interface SheetView {
  face: PlanFace;
  ox: number;
  oy: number;
  k: number;
  width: number;
}

/** 图纸坐标 → 板面坐标（反面视图左右镜像） */
export function paperToBoard(v: SheetView, p: { x: number; y: number }) {
  const x = (p.x - v.ox) / v.k;
  return { x: v.face === 'bottom' ? v.width - x : x, y: (v.oy - p.y) / v.k };
}

export interface SheetResult {
  svg: string;
  snaps: SheetSnap[];
  views: SheetView[];
  /** 平面视图比例 1:scale */
  scale: number;
  paper: { width: number; height: number };
}

interface Box {
  w: number;
  h: number;
}

function viewBox(v: PlanView, k: number): Box {
  const m = viewMargin(v, k);
  return {
    w: v.width * k + m.left + m.right,
    h: v.depth * k + m.above + m.below,
  };
}

type Arrangement = 'row' | 'column';

/** 选出能放下两个视图的最大比例与排布方式 */
export function chooseLayout(
  views: PlanView[],
  area: Box,
): { scale: number; arrangement: Arrangement } {
  for (const s of SCALES) {
    const boxes = views.map((v) => viewBox(v, 1 / s));
    const rowW = boxes.reduce((a, b) => a + b.w, 0) + VIEW_GAP * (boxes.length - 1);
    const rowH = Math.max(...boxes.map((b) => b.h));
    const colW = Math.max(...boxes.map((b) => b.w));
    const colH = boxes.reduce((a, b) => a + b.h, 0) + VIEW_GAP * (boxes.length - 1);
    const rowFits = rowW <= area.w && rowH <= area.h;
    const colFits = colW <= area.w && colH <= area.h;
    if (rowFits || colFits) {
      // 两种都放得下时，选更“饱满”的一种
      if (rowFits && colFits) {
        const rowFill = Math.min(area.w / rowW, area.h / rowH);
        const colFill = Math.min(area.w / colW, area.h / colH);
        return { scale: s, arrangement: rowFill <= colFill ? 'row' : 'column' };
      }
      return { scale: s, arrangement: rowFits ? 'row' : 'column' };
    }
  }
  return { scale: SCALES[SCALES.length - 1] ?? 100, arrangement: 'column' };
}

const SIDE_NAME: Record<Side, string> = { front: '前', right: '右', back: '后', left: '左' };

/** 相同剖面的边合并为一组 */
export function profileGroups(doc: Board): Array<{ label: string; profile: EdgeProfile }> {
  if (doc.outline.kind !== 'rect') return [{ label: '周边', profile: doc.edges.front }];
  const groups: Array<{ sides: Side[]; profile: EdgeProfile }> = [];
  for (const side of ['front', 'back', 'left', 'right'] as Side[]) {
    const p = doc.edges[side];
    const g = groups.find((x) => JSON.stringify(x.profile) === JSON.stringify(p));
    if (g) g.sides.push(side);
    else groups.push({ sides: [side], profile: p });
  }
  return groups.map((g) => ({
    label: g.sides.length === 4 ? '四边' : `${g.sides.map((s) => SIDE_NAME[s]).join('/')}边`,
    profile: g.profile,
  }));
}

/** 剖面详图比例（图纸毫米 / 实物毫米），保证板厚画出来不超过 maxH */
function detailK(t: number, maxH: number): number {
  for (const k of [5, 4, 2, 1, 0.5, 0.25, 0.2, 0.1]) if (t * k <= maxH) return k;
  return 0.05;
}

function ratioText(k: number): string {
  return k >= 1 ? `${fmt(k)}:1` : `1:${fmt(1 / k)}`;
}

function drawProfiles(svg: SvgBuilder, doc: Board, x0: number, y0: number, maxW: number) {
  const t = doc.thickness;
  const k = detailK(t, BAND_H - 14);
  let x = x0;
  const baseY = y0 + BAND_H - 6;
  for (const g of profileGroups(doc)) {
    const ins = profileInset(g.profile, t);
    const len = Math.max(t * 1.6, Math.max(ins.top, ins.bottom) + t * 0.8);
    const label = `${g.label}：${profileText(g.profile)}`;
    const w = Math.max(len * k + 10, textWidth(label, 2.5) + 2);
    if (x + w > x0 + maxW) break;
    const toPaper = { a: k, b: 0, c: 0, d: -k, e: x, f: baseY };
    const open: Path = transformPath(profilePath(g.profile, t, len), toPaper);
    const d = toSvgD(open);
    svg.path(`${d}Z`, 'hatch');
    svg.path(d, 'o');
    const right = x + len * k;
    svg.line(right, baseY, right, baseY - t * k, 't');
    if (g.profile.kind === 'banding') {
      const bx = x + g.profile.thickness * k;
      svg.line(bx, baseY, bx, baseY - t * k, 't');
    }
    // 板厚标注
    const dx = right + 3;
    svg.line(right + 0.8, baseY, dx + 1, baseY, 't');
    svg.line(right + 0.8, baseY - t * k, dx + 1, baseY - t * k, 't');
    svg.line(dx, baseY, dx, baseY - t * k, 't');
    svg.text(dx + 3, baseY - (t * k) / 2 + 1, formatMm(t), 'ts', 'start');
    svg.text(x, y0 + 4, label, 'ts', 'start');
    svg.text(x, baseY + 4, `剖面 ${ratioText(k)}`, 'ts', 'start');
    x += w + 6;
  }
}

function drawTitleBlock(svg: SvgBuilder, doc: Board, x: number, y: number, scale: number) {
  const tb = doc.title;
  svg.rect(x, y, TITLE_W, TITLE_H, 'fr');
  const cols = [0, 18, 90, 108, TITLE_W];
  const rowH = TITLE_H / 4;
  for (let r = 1; r < 4; r++) svg.line(x, y + r * rowH, x + TITLE_W, y + r * rowH, 't');
  for (const c of cols.slice(1, -1)) svg.line(x + c, y, x + c, y + TITLE_H, 't');
  const cell = (row: number, col: number, s: string, cls = 'tx') => {
    const cx = x + (cols[col] ?? 0) + 1.5;
    svg.text(cx, y + row * rowH + rowH / 2 + 1.1, s, cls);
  };
  cell(0, 0, '名称');
  cell(0, 1, tb.name || '桌板');
  cell(0, 2, '比例');
  cell(0, 3, `1:${fmt(scale)}`);
  cell(1, 0, '材料');
  cell(1, 1, tb.material);
  cell(1, 2, '数量');
  cell(1, 3, String(tb.quantity));
  cell(2, 0, '板厚');
  cell(2, 1, `${formatMm(doc.thickness)} mm`);
  cell(2, 2, '日期');
  cell(2, 3, tb.date);
  cell(3, 0, '备注');
  cell(3, 1, tb.note);
  cell(3, 2, '单位');
  cell(3, 3, 'mm');
}

/**
 * annotationScale：视图内标注（线宽、文字、箭头、尺寸线间距）的大小倍数。
 * 导出用默认 1；屏幕放大查看时传 1/放大倍数，使标注在屏幕上保持原大小
 */
export function renderSheet(doc: Board, annotationScale = 1): SheetResult {
  const u = Math.min(1, Math.max(0.05, annotationScale));
  const paper = PAPER[doc.title.paper];
  const inner = {
    x: MARGIN,
    y: MARGIN,
    w: paper.width - 2 * MARGIN,
    h: paper.height - 2 * MARGIN,
  };
  const area = { x: inner.x + 4, y: inner.y + 4, w: inner.w - 8, h: inner.h - BAND_H - 8 };

  const views = doc.showBottom
    ? [buildPlan(doc, 'top'), buildPlan(doc, 'bottom')]
    : [buildPlan(doc, 'top')];
  const { scale, arrangement } = chooseLayout(views, area);
  const k = 1 / scale;
  const boxes = views.map((v) => viewBox(v, k));

  const svg = new SvgBuilder();
  const snaps: SheetSnap[] = [];
  const sheetViews: SheetView[] = [];
  svg.rect(inner.x, inner.y, inner.w, inner.h, 'fr');

  const totalW =
    arrangement === 'row'
      ? boxes.reduce((a, b) => a + b.w, 0) + VIEW_GAP
      : Math.max(...boxes.map((b) => b.w));
  const totalH =
    arrangement === 'row'
      ? Math.max(...boxes.map((b) => b.h))
      : boxes.reduce((a, b) => a + b.h, 0) + VIEW_GAP;
  let cx = area.x + (area.w - totalW) / 2;
  let cy = area.y + (area.h - totalH) / 2;
  views.forEach((v, i) => {
    const b = boxes[i] as Box;
    const bx = arrangement === 'row' ? cx : area.x + (area.w - b.w) / 2;
    const by = arrangement === 'row' ? cy + (totalH - b.h) / 2 : cy;
    const vs = new SvgBuilder();
    const extSnaps = drawPlan(vs, v, {
      ox: bx + viewMargin(v, k).left,
      oy: by + viewMargin(v, k).above + v.depth * k,
      k,
      width: v.width,
      depth: v.depth,
      u,
    });
    svg.group(vs, `class="v" style="--u:${fmt(u)}"`);
    const ox = bx + viewMargin(v, k).left;
    const oy = by + viewMargin(v, k).above + v.depth * k;
    sheetViews.push({ face: v.face, ox, oy, k, width: v.width });
    const P = (p: { x: number; y: number }) => ({ x: ox + p.x * k, y: oy - p.y * k });
    for (const t of v.snaps) {
      snaps.push({
        face: v.face,
        key: t.key,
        geom:
          t.geom.kind === 'point'
            ? { kind: 'point', p: P(t.geom.p) }
            : { kind: 'line', a: P(t.geom.a), b: P(t.geom.b) },
      });
    }
    for (const t of extSnaps) snaps.push({ face: v.face, key: t.key, geom: t.geom });
    if (arrangement === 'row') cx += b.w + VIEW_GAP;
    else cy += b.h + VIEW_GAP;
  });

  const bandY = inner.y + inner.h - BAND_H;
  svg.line(inner.x, bandY, inner.x + inner.w, bandY, 't');
  const tbX = inner.x + inner.w - TITLE_W;
  const tbY = inner.y + inner.h - TITLE_H;
  drawProfiles(svg, doc, inner.x + 4, bandY, tbX - inner.x - 10);
  drawTitleBlock(svg, doc, tbX, tbY, scale);

  const defs =
    '<defs><pattern id="hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="1.2" stroke="#000" stroke-width=".12"/></pattern>' +
    '<pattern id="hatch2" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="1.2" stroke="#000" stroke-width=".12"/></pattern></defs>';
  const out =
    `<svg xmlns="http://www.w3.org/2000/svg" class="sd" width="${paper.width}mm" height="${paper.height}mm" viewBox="0 0 ${paper.width} ${paper.height}">` +
    `<title>${esc(doc.title.name || 'SlabDraft')}</title>` +
    `<style>${SHEET_STYLE}${dimCss(doc.dimStyle, u)}</style>${defs}` +
    `<rect x="0" y="0" width="${paper.width}" height="${paper.height}" fill="#fff"/>` +
    `${svg.toString()}</svg>`;
  return { svg: out, snaps, views: sheetViews, scale, paper };
}
