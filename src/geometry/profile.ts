import type { EdgeProfile, Mm } from '../model/types';
import { type Path, type Point, polyline } from './path';

/**
 * 边缘剖面轮廓：以板边为 x=0、板底为 y=0，板体在 x>0 一侧，y 向上。
 * 返回从板顶内侧 (len, t) 起、经过边缘、到板底内侧 (len, 0) 的开放路径。
 */
export function profilePath(profile: EdgeProfile, t: Mm, len: Mm): Path {
  const top: Point = { x: len, y: t };
  const bottom: Point = { x: len, y: 0 };
  switch (profile.kind) {
    case 'straight':
    case 'banding':
      return polyline([top, { x: 0, y: t }, { x: 0, y: 0 }, bottom]);
    case 'roundTop': {
      const r = clampR(profile.r, t);
      return [
        { k: 'M', p: top },
        { k: 'L', p: { x: r, y: t } },
        { k: 'A', rx: r, ry: r, rot: 0, large: 0, sweep: 1, p: { x: 0, y: t - r } },
        { k: 'L', p: { x: 0, y: 0 } },
        { k: 'L', p: bottom },
      ];
    }
    case 'roundBoth': {
      const r = clampR(profile.r, t / 2);
      return [
        { k: 'M', p: top },
        { k: 'L', p: { x: r, y: t } },
        { k: 'A', rx: r, ry: r, rot: 0, large: 0, sweep: 1, p: { x: 0, y: t - r } },
        { k: 'L', p: { x: 0, y: r } },
        { k: 'A', rx: r, ry: r, rot: 0, large: 0, sweep: 1, p: { x: r, y: 0 } },
        { k: 'L', p: bottom },
      ];
    }
    case 'bevel': {
      const dv = Math.min(Math.max(profile.depth, 0), t);
      const dh = bevelRun(dv, profile.angle);
      return polyline([top, { x: dh, y: t }, { x: 0, y: t - dv }, { x: 0, y: 0 }, bottom]);
    }
    case 'knife': {
      const e = Math.min(Math.max(profile.edge, 0), t);
      const dh = bevelRun(t - e, profile.angle);
      return polyline([top, { x: 0, y: t }, { x: 0, y: t - e }, { x: dh, y: 0 }, bottom]);
    }
  }
}

/** 剖面在板面方向上占用的宽度：正面看到的切线离边距离、反面看到的切线离边距离 */
export function profileInset(profile: EdgeProfile, t: Mm): { top: Mm; bottom: Mm } {
  switch (profile.kind) {
    case 'straight':
      return { top: 0, bottom: 0 };
    case 'banding':
      return { top: profile.thickness, bottom: profile.thickness };
    case 'roundTop':
      return { top: clampR(profile.r, t), bottom: 0 };
    case 'roundBoth': {
      const r = clampR(profile.r, t / 2);
      return { top: r, bottom: r };
    }
    case 'bevel':
      return { top: bevelRun(Math.min(Math.max(profile.depth, 0), t), profile.angle), bottom: 0 };
    case 'knife': {
      const e = Math.min(Math.max(profile.edge, 0), t);
      return { top: 0, bottom: bevelRun(t - e, profile.angle) };
    }
  }
}

function clampR(r: Mm, max: Mm): Mm {
  return Math.max(0, Math.min(r, max));
}

/** 竖直高 h、与水平面夹角 angle 的斜面水平跨度 */
function bevelRun(h: Mm, angle: number): Mm {
  const a = Math.min(Math.max(angle, 1), 89);
  return h / Math.tan((a * Math.PI) / 180);
}

export const PROFILE_LABEL: Record<EdgeProfile['kind'], string> = {
  straight: '直边',
  roundTop: '上圆边',
  roundBoth: '上下圆边',
  bevel: '斜边',
  knife: '刀口',
  banding: '封边',
};

export function profileText(p: EdgeProfile): string {
  switch (p.kind) {
    case 'straight':
      return '直边';
    case 'roundTop':
      return `上圆边 R${p.r}`;
    case 'roundBoth':
      return `上下圆边 R${p.r}`;
    case 'bevel':
      return `斜边 ${p.angle}°×${p.depth}`;
    case 'knife':
      return `刀口 ${p.angle}° 留边${p.edge}`;
    case 'banding':
      return `封边 ${p.thickness}`;
  }
}
