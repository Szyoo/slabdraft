import type { Size } from '../geometry/outline';
import type { Mm } from '../model/types';
import type { LiftFrameParams } from './types';

/** 一侧支架的落位（板面坐标） */
export interface BracketLayout {
  /** 支架中心线 x */
  x: Mm;
  /** 支架前端、后端 y */
  y0: Mm;
  y1: Mm;
  /** 螺丝孔中心 y */
  holes: Mm[];
}

export interface LiftFrameLayout {
  brackets: [BracketLayout, BracketLayout];
  /** 立柱中心 y */
  columnY: Mm;
  /** 两支架中心距 */
  span: Mm;
  /** 横梁螺丝孔中心 x：左组从左支架量，右组从右支架量；y 均为 columnY */
  beamHoles: [Mm[], Mm[]];
}

/** 以 c 为中心、等距 pitch 排 n 个 */
function row(c: Mm, n: number, pitch: Mm): Mm[] {
  return Array.from({ length: n }, (_, i) => c + (i - (n - 1) / 2) * pitch);
}

export function liftFrameLayout(p: LiftFrameParams, size: Size): LiftFrameLayout {
  const y0 = p.frontGap;
  const y1 = p.frontGap + p.bracketLength;
  const n = Math.max(0, Math.floor(p.holeCount));
  const mid = (y0 + y1) / 2;
  const holes = row(mid, n, p.holePitch);
  const mk = (x: Mm): BracketLayout => ({ x, y0, y1, holes });
  const left = p.sideInset;
  const right = size.width - p.sideInset;
  const nb = p.beam ? Math.max(0, Math.floor(p.beamHoleCount ?? 0)) : 0;
  return {
    brackets: [mk(left), mk(right)],
    columnY: y0 + p.columnOffset,
    span: right - left,
    beamHoles: [
      row(left + p.beamHoleOffset, nb, p.beamHolePitch),
      row(right - p.beamHoleOffset, nb, p.beamHolePitch),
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
  const { span } = liftFrameLayout(p, size);
  if (span < p.spanMin || span > p.spanMax) {
    out.push(`支架中心距 ${span} 超出横梁可调范围 ${p.spanMin}–${p.spanMax}`);
  }
  if (p.frontGap < 0 || p.frontGap + p.bracketLength > size.depth) {
    out.push('支架前后超出桌板');
  }
  if (p.sideInset < p.bracketWidth / 2) out.push('支架左右超出桌板');
  const n = Math.max(0, Math.floor(p.holeCount));
  if (n > 1 && (n - 1) * p.holePitch > p.bracketLength) out.push('螺丝孔排布超出支架长度');
  const [bl, br] = liftFrameLayout(p, size).beamHoles;
  const lastL = bl[bl.length - 1];
  const firstR = br[0];
  if (lastL !== undefined && firstR !== undefined && lastL >= firstR) {
    out.push('横梁左右两组螺丝孔重叠，横梁缩不到这么短');
  }
  if (bl.length > 0 && p.beamHoleOffset - ((bl.length - 1) * p.beamHolePitch) / 2 < p.columnX / 2) {
    out.push('横梁螺丝孔落在立柱范围内');
  }
  if (depth >= thickness) out.push(`螺丝孔深 ${depth} 不小于板厚 ${thickness}，会打穿`);
  return out;
}

export function defaultLiftFrame(size: Size): LiftFrameParams {
  // 常见上支架 550–650 长；板深不够时缩短并取整到 10
  const bracketLength = Math.max(100, Math.min(600, Math.floor((size.depth - 100) / 10) * 10));
  return {
    sideInset: 100,
    bracketLength,
    bracketWidth: 60,
    frontGap: Math.round((size.depth - bracketLength) / 2),
    columnShape: 'rect',
    columnX: 70,
    columnY: 50,
    columnOffset: Math.round(bracketLength / 2),
    holeCount: 4,
    holePitch: 160,
    holeDiameter: 5,
    beam: true,
    beamWidth: 50,
    beamHoleCount: 1,
    beamHoleOffset: 200,
    beamHolePitch: 30,
    beamHoleDiameter: 5,
    spanMin: 1000,
    spanMax: 1600,
  };
}
