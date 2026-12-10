import { describe, expect, it } from 'vitest';
import { createFeature } from '../../src/features';
import { outlineSize } from '../../src/geometry/outline';
import { createBoard } from '../../src/model/document';
import { renderSheet } from '../../src/sheet';
import { dimCss } from '../../src/sheet/svg';
import { buildPlan } from '../../src/views/plan';

function withHole() {
  const doc = createBoard();
  doc.features = [];
  const hole = createFeature('hole', outlineSize(doc));
  hole.face = 'through';
  doc.features.push(hole);
  return { doc, hole };
}

describe('隐藏部件', () => {
  it('不画部件、自带尺寸和引出文字，量到它的自定义尺寸也隐藏', () => {
    const { doc, hole } = withHole();
    doc.dimensions = [
      {
        id: 'm1',
        view: 'top',
        a: { key: 'o:0' },
        b: { key: `f:${hole.id}:0:c` },
        from: { x: 0, y: 0 },
        to: { x: 100, y: 0 },
        offset: 0,
        axis: 'x',
      },
      {
        id: 'm2',
        view: 'top',
        a: { key: 'md:m1:b' },
        b: { key: 'o:1' },
        from: { x: 100, y: 0 },
        to: { x: 1400, y: 0 },
        offset: 0,
        axis: 'x',
      },
    ];
    const shown = buildPlan(doc, 'top');
    expect(shown.features).toHaveLength(1);
    expect(shown.dims.some((d) => d.key?.includes(hole.id))).toBe(true);
    expect(shown.dims.filter((d) => d.manualId)).toHaveLength(2);

    hole.hidden = true;
    const top = buildPlan(doc, 'top');
    expect(top.features).toHaveLength(0);
    expect(top.dims.some((d) => d.key?.includes(hole.id))).toBe(false);
    expect(top.callouts).toHaveLength(0);
    // 接在它上面的那道也一起隐藏
    expect(top.dims.filter((d) => d.manualId)).toHaveLength(0);
    expect(top.snaps.some((t) => t.key.startsWith(`f:${hole.id}:`))).toBe(false);
    expect(buildPlan(doc, 'bottom').features).toHaveLength(0);
  });
});

describe('拆分连续尺寸', () => {
  const at = (x: number) => ({ x, y: 700 });
  const chainDoc = () => {
    const doc = createBoard();
    doc.dimensions = [
      { id: 'a', view: 'top', from: at(0), to: at(300), offset: 0, axis: 'x' },
      { id: 'b', view: 'top', from: at(300), to: at(700), offset: 0, axis: 'x' },
      { id: 'c', view: 'top', from: at(700), to: at(1000), offset: 0, axis: 'x' },
    ];
    return doc;
  };
  const chains = (doc: ReturnType<typeof createBoard>) => {
    const out: Record<string, string> = {};
    for (const d of buildPlan(doc, 'top').dims) if (d.manualId) out[d.manualId] = d.chain ?? '';
    return out;
  };

  it('拆出中间一道单独排，两边仍是一串', () => {
    const doc = chainDoc();
    expect(new Set(Object.values(chains(doc))).size).toBe(1);
    doc.dimensions = doc.dimensions.map((d) =>
      d.id === 'b' ? { ...d, solo: true } : { ...d, group: 'a' },
    );
    const c = chains(doc);
    expect(c.a).toBe(c.c);
    expect(c.b).not.toBe(c.a);
    // 拆出的那道和剩下的不在同一层
    const dims = buildPlan(doc, 'top').dims;
    const tier = (id: string) => dims.find((d) => d.manualId === id)?.tier;
    expect(tier('a')).toBe(tier('c'));
    expect(tier('b')).not.toBe(tier('a'));
  });

  it('不拆时中间断开的两段各成一串', () => {
    const doc = chainDoc();
    doc.dimensions = doc.dimensions.filter((d) => d.id !== 'b');
    const c = chains(doc);
    expect(c.a).not.toBe(c.c);
  });

  it('自带连续尺寸按标识拆出', () => {
    const doc = createBoard();
    doc.features = [];
    const size = outlineSize(doc);
    for (const x of [300, 900]) {
      const s = createFeature('slot', size);
      s.edge = 'front';
      s.placement.x = { from: 'left', offset: x };
      doc.features.push(s);
    }
    const edge = buildPlan(doc, 'top').dims.filter((d) => d.chain === 'edge-front');
    expect(edge.length).toBeGreaterThan(2);
    const key = edge[1]?.key as string;
    doc.dimSolo = [key];
    const after = buildPlan(doc, 'top').dims;
    expect(after.find((d) => d.key === key)?.chain).toBeUndefined();
    expect(after.filter((d) => d.chain === 'edge-front')).toHaveLength(edge.length - 1);
  });
});

describe('拖动引出文字', () => {
  it('引出文字画在拖到的拐点，可点选拖动', () => {
    const { doc, hole } = withHole();
    const auto = renderSheet(doc).svg;
    expect(auto).toContain(`data-callout="top/${hole.id}"`);
    doc.calloutAt = { [`top/${hole.id}`]: { x: 1500, y: 650 } };
    const plan = buildPlan(doc, 'top');
    expect(plan.callouts[0]?.at).toEqual({ x: 1500, y: 650 });
    // 拖到板外时撑开边距
    expect(plan.reach.right).toBe(100);
    const svg = renderSheet(doc).svg;
    const g = svg.match(new RegExp(`data-callout="top/${hole.id}"[^>]*data-ex="([^"]+)"`));
    const sheet = renderSheet(doc);
    const v = sheet.views.find((x) => x.face === 'top');
    expect(Number(g?.[1])).toBeCloseTo((v?.ox ?? 0) + 1500 * (v?.k ?? 0));
    // 反面的位置另记
    expect(buildPlan(doc, 'bottom').callouts[0]?.at).toBeUndefined();
  });
});

describe('尺寸线样式', () => {
  it('不设时不加覆盖规则，尺寸线、箭头、文字用各自的类名', () => {
    const doc = createBoard();
    const svg = renderSheet(doc).svg;
    expect(svg.split('.sd .v .d{')).toHaveLength(2);
    expect(svg).toContain('<line class="d"');
    expect(svg).toContain('class="da"');
    expect(svg).toContain('class="tx dt"');
  });

  it('统一设线型、颜色、粗细，随标注倍率缩放', () => {
    expect(dimCss({ line: 'dashed', color: '#2563eb', width: 0.25 }, 1)).toBe(
      '.sd .v .d{stroke:#2563eb;stroke-width:0.25px;stroke-dasharray:2 1}.sd .v .da,.sd .v .dt{fill:#2563eb}',
    );
    expect(dimCss({ width: 0.5 }, 0.5)).toBe('.sd .v .d{stroke-width:0.25px}');
    // 不合法的颜色不写进样式
    expect(dimCss({ color: 'red;}x{' })).not.toContain('red');
    const doc = createBoard();
    doc.dimStyle = { line: 'dotted', color: '#dc2626' };
    expect(renderSheet(doc).svg).toContain('.sd .v .da,.sd .v .dt{fill:#dc2626}');
  });
});
