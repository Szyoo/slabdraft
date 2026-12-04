import type { Size } from '../geometry/outline';
import type { Mm } from '../model/types';
import type { LiftFrameParams } from './types';

/** 一侧支架的落位（板面坐标） */
export interface BracketLayout {
  /** 支架中心线 x */
  x: Mm;
  /** 支架外沿 x */
  outer: Mm;
  /** 支架螺丝孔所在直线 x */
  holeX: Mm;
  /** 支架前端、后端 y */
  y0: Mm;
  y1: Mm;
  /** 螺丝孔中心 y，由前到后 */
  holes: Mm[];
}

export interface BeamHoleGroup {
  x: Mm;
  ys: Mm[];
}

export interface LiftFrameLayout {
  brackets: [BracketLayout, BracketLayout];
  /** 立柱、横梁中线 y（板深中线） */
  columnY: Mm;
  /** 两侧支架外沿距 */
  span: Mm;
  /** 横梁螺丝孔：左组从左支架孔线量，右组从右支架孔线量；每组同一 x，沿前后方向排 ys */
  beamHoles: [BeamHoleGroup, BeamHoleGroup];
}

/** 以 c 为中心、等距 pitch 排 n 个 */
function row(c: Mm, n: number, pitch: Mm): Mm[] {
  return Array.from({ length: n }, (_, i) => c + (i - (n - 1) / 2) * pitch);
}

/** 以 c 为中心的对称孔位：每个间距一对孔，0 为中心单孔；去重后由小到大 */
export function symmetricHoles(c: Mm, spacings: Mm[]): Mm[] {
  const ys = spacings.flatMap((s) => (s > 0 ? [c - s / 2, c + s / 2] : [c]));
  return [...new Set(ys.map((y) => Math.round(y * 1000) / 1000))].sort((a, b) => a - b);
}

/** 整个桌架在板上居中：左右按外沿距对称，前后以板深中线对称 */
export function liftFrameLayout(p: LiftFrameParams, size: Size): LiftFrameLayout {
  const cy = size.depth / 2;
  const y0 = cy - p.bracketLength / 2;
  const y1 = cy + p.bracketLength / 2;
  const holes = symmetricHoles(cy, p.holeSpacings ?? []);
  const outerL = (size.width - p.span) / 2;
  const outerR = (size.width + p.span) / 2;
  const w = p.bracketWidth;
  const nb = p.beam ? Math.max(0, Math.floor(p.beamHoleCount ?? 0)) : 0;
  const beamYs = row(cy, nb, p.beamHolePitch);
  const left: BracketLayout = {
    x: outerL + w / 2,
    outer: outerL,
    holeX: outerL + p.holeLineInset,
    y0,
    y1,
    holes,
  };
  const right: BracketLayout = {
    x: outerR - w / 2,
    outer: outerR,
    holeX: outerR - p.holeLineInset,
    y0,
    y1,
    holes,
  };
  return {
    brackets: [left, right],
    columnY: cy,
    span: p.span,
    beamHoles: [
      { x: left.holeX + p.beamHoleOffset, ys: beamYs },
      { x: right.holeX - p.beamHoleOffset, ys: beamYs },
    ],
  };
}

/** 桌架与板尺寸是否匹配，返回问题列表（空表示没问题） */
export function liftFrameIssues(
  p: LiftFrameParams,
  size: Size,
  thickness: Mm,
  depth: Mm,
): string[] {
  const out: string[] = [];
  const l = liftFrameLayout(p, size);
  if (p.span < p.spanMin || p.span > p.spanMax) {
    out.push(`支架外沿距 ${p.span} 超出横梁可调范围 ${p.spanMin}–${p.spanMax}`);
  }
  if (p.span > size.width) out.push('支架左右超出桌板');
  if (p.bracketLength > size.depth) out.push('支架前后超出桌板');
  const maxSpacing = Math.max(0, ...(p.holeSpacings ?? []));
  if (maxSpacing > p.bracketLength) out.push('螺丝孔排布超出支架长度');
  if (p.holeLineInset < 0 || p.holeLineInset > p.bracketWidth) out.push('支架孔线不在支架宽度内');
  const [bl, br] = l.beamHoles;
  if (bl.ys.length > 0 && bl.x >= br.x) out.push('横梁左右两组螺丝孔重叠，横梁缩不到这么短');
  if (depth >= thickness) out.push(`螺丝孔深 ${depth} 不小于板厚 ${thickness}，会打穿`);
  return out;
}

/** 按型号填入的桌架参数（来自厂家安装图） */
export const LIFT_FRAME_PRESETS: Record<string, Omit<LiftFrameParams, 'span'>> = {
  'Pro / Max-D / Max': {
    spanMin: 975,
    spanMax: 1645,
    bracketLength: 575,
    bracketWidth: 70,
    holeLineInset: 15,
    holeSpacings: [116, 283, 543],
    holeDiameter: 5,
    columnShape: 'rect',
    columnX: 70,
    columnY: 70,
    beam: true,
    beamWidth: 100,
    beamHoleCount: 2,
    beamHoleOffset: 412.5,
    beamHolePitch: 75,
    beamHoleDiameter: 5,
  },
};

/** 外沿距默认取板宽减 150，并收进可调范围 */
export function defaultSpan(width: Mm, min: Mm, max: Mm): Mm {
  return Math.min(max, Math.max(min, width - 150));
}

export function defaultLiftFrame(size: Size): LiftFrameParams {
  const preset = LIFT_FRAME_PRESETS['Pro / Max-D / Max'] as Omit<LiftFrameParams, 'span'>;
  return {
    ...preset,
    holeSpacings: [...preset.holeSpacings],
    span: defaultSpan(size.width, preset.spanMin, preset.spanMax),
  };
}
