import type { Mm } from '../model/types';

/** 反面视图 = 正面沿板宽方向左右镜像（从底面看） */
export function mirrorX(x: Mm, width: Mm): Mm {
  return width - x;
}
