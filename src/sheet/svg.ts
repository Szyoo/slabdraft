import { fmt } from '../geometry/path';

/** 线型与字体，单位均为图纸毫米；选择器限定在根节点 .sd 内，内嵌到页面时不影响其他元素 */
export const SHEET_STYLE = `
.sd .o{fill:none;stroke:#000;stroke-width:.5;stroke-linejoin:round;stroke-linecap:round}
.sd .f{fill:none;stroke:var(--c,#000);stroke-width:.35;stroke-linejoin:round}
.sd .h{fill:none;stroke:var(--c,#000);stroke-width:.25;stroke-dasharray:2.4 1.2}
.sd .p{fill:none;stroke:var(--c,#000);stroke-width:.3;stroke-dasharray:3 .6 .5 .6 .5 .6}
.sd .c{fill:none;stroke:var(--c,#000);stroke-width:.18;stroke-dasharray:6 1.2 1 1.2}
.sd .t{fill:none;stroke:var(--c,#000);stroke-width:.18}
.sd .fr{fill:none;stroke:#000;stroke-width:.7}
.sd .cut{fill:#fff;stroke:none}
.sd .ar{fill:#000;stroke:none}
.sd .hatch{fill:url(#hatch);stroke:none}
.sd .hatch2{fill:url(#hatch2);stroke:none}
.sd text{font-family:"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC",sans-serif;fill:#000}
.sd .tx{font-size:3px}
.sd .ts{font-size:2.5px}
.sd .tl{font-size:4px;font-weight:600}
.sd .hit{fill:#000;fill-opacity:0;stroke:#000;stroke-opacity:0;stroke-width:2.5px;pointer-events:all}
.sd .v .hit{stroke-width:calc(2.5px*var(--u))}
.sd .v .o{stroke-width:calc(.5px*var(--u))}
.sd .v .f{stroke-width:calc(.35px*var(--u))}
.sd .v .h{stroke-width:calc(.25px*var(--u));stroke-dasharray:calc(2.4px*var(--u)) calc(1.2px*var(--u))}
.sd .v .p{stroke-width:calc(.3px*var(--u));stroke-dasharray:calc(3px*var(--u)) calc(.6px*var(--u)) calc(.5px*var(--u)) calc(.6px*var(--u)) calc(.5px*var(--u)) calc(.6px*var(--u))}
.sd .v .c{stroke-width:calc(.18px*var(--u));stroke-dasharray:calc(6px*var(--u)) calc(1.2px*var(--u)) calc(1px*var(--u)) calc(1.2px*var(--u))}
.sd .v .t{stroke-width:calc(.18px*var(--u))}
.sd .v .tx{font-size:calc(3px*var(--u))}
.sd .v .tl{font-size:calc(4px*var(--u))}
`;

export function esc(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c,
  );
}

/** 简单的 SVG 片段拼接器 */
export class SvgBuilder {
  private parts: string[] = [];

  raw(s: string): this {
    this.parts.push(s);
    return this;
  }

  path(d: string, cls: string, extra = ''): this {
    if (d) this.parts.push(`<path class="${cls}" d="${d}"${extra ? ` ${extra}` : ''}/>`);
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number, cls: string): this {
    this.parts.push(
      `<line class="${cls}" x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}"/>`,
    );
    return this;
  }

  rect(x: number, y: number, w: number, h: number, cls: string): this {
    this.parts.push(
      `<rect class="${cls}" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"/>`,
    );
    return this;
  }

  /** anchor: start | middle | end；rotate 为绕文字锚点旋转角度 */
  text(
    x: number,
    y: number,
    s: string,
    cls = 'tx',
    anchor: 'start' | 'middle' | 'end' = 'start',
    rotate = 0,
  ): this {
    const tr = rotate ? ` transform="rotate(${fmt(rotate)} ${fmt(x)} ${fmt(y)})"` : '';
    this.parts.push(
      `<text class="${cls}" x="${fmt(x)}" y="${fmt(y)}" text-anchor="${anchor}"${tr}>${esc(s)}</text>`,
    );
    return this;
  }

  group(inner: SvgBuilder, attrs = ''): this {
    this.parts.push(`<g${attrs ? ` ${attrs}` : ''}>${inner.toString()}</g>`);
    return this;
  }

  toString(): string {
    return this.parts.join('');
  }
}

/** 估算文字宽度（中文按全角、其余按半角） */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += (ch.codePointAt(0) ?? 0) < 0x100 ? 0.56 : 1;
  return w * size;
}
