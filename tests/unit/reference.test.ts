import { describe, expect, it } from 'vitest';
import { createFeature, type Feature, featureCallout } from '../../src/features';
import { outlineSize } from '../../src/geometry/outline';
import { createBoard } from '../../src/model/document';
import { renderSheet } from '../../src/sheet';
import { referenceIssues } from '../../src/views/interference';
import { buildPlan } from '../../src/views/plan';

function setup() {
  const doc = createBoard();
  doc.features = [];
  const size = outlineSize(doc);
  const ref = createFeature('reference', size) as Feature & { kind: 'reference' };
  ref.label = '显示器底座';
  ref.placement = {
    x: { from: 'center', offset: 0 },
    y: { from: 'back', offset: 150 },
    rotation: 0,
  };
  return { doc, size, ref };
}

describe('参考物', () => {
  it('只画在所在面，不标尺寸，引出文字带名称', () => {
    const { doc, ref } = setup();
    doc.features.push(ref);
    const top = buildPlan(doc, 'top');
    expect(top.features.map((d) => d.feature.id)).toContain(ref.id);
    expect(top.dims.filter((d) => d.key?.includes(ref.id))).toHaveLength(0);
    expect(top.callouts.some((c) => c.text.startsWith('显示器底座 参考 300×220'))).toBe(true);
    const bottom = buildPlan(doc, 'bottom');
    expect(bottom.features.map((d) => d.feature.id)).not.toContain(ref.id);
    expect(featureCallout(ref)).toBe('参考 300×220 R10');
  });

  it('画在板外形裁剪之外，伸出板边也看得到', () => {
    const { doc, ref } = setup();
    ref.color = '#2563eb';
    ref.placement.y = { from: 'back', offset: 0 };
    doc.features.push(ref);
    const svg = renderSheet(doc).svg;
    // 参考物组在裁剪组之后、带自己的颜色
    const i = svg.indexOf('--c:#2563eb');
    expect(i).toBeGreaterThan(svg.indexOf('clip-path="url(#clip-top)"'));
    expect(referenceIssues(doc, ref)).toEqual(['超出板边']);
  });

  it('与同一面或贯穿的部件重叠时提示，反面的不算', () => {
    const { doc, size, ref } = setup();
    const hole = createFeature('hole', size);
    hole.label = '支架孔';
    hole.placement = ref.placement;
    const batten = createFeature('batten', size) as Feature & { kind: 'batten' };
    batten.params.symmetric = false;
    batten.placement = { ...ref.placement, rotation: 0 };
    doc.features.push(ref, hole, batten);
    expect(referenceIssues(doc, ref)).toEqual(['与「支架孔」重叠']);
    // 挪开后不再重叠
    hole.placement = { ...hole.placement, x: { from: 'left', offset: 80 } };
    expect(referenceIssues(doc, ref)).toEqual([]);
    // 放到反面就要和加强筋比
    ref.face = 'bottom';
    expect(referenceIssues(doc, ref)).toEqual(['与「加强筋」重叠']);
  });

  it('只贴边不算重叠；自定义形状按顶点画', () => {
    const { doc, size, ref } = setup();
    const cut = createFeature('rectCut', size);
    cut.face = 'top';
    cut.params = { width: 100, height: 100, cornerRadius: 0 };
    // 参考物右边在 x = W/2 + 150；矩形槽左边贴上去
    cut.placement = {
      x: { from: 'center', offset: 200 },
      y: ref.placement.y,
      rotation: 0,
    };
    ref.params.cornerRadius = 0;
    doc.features.push(ref, cut);
    expect(referenceIssues(doc, ref)).toEqual([]);
    ref.params.shape = 'polygon';
    ref.params.points = [
      { x: -100, y: -50 },
      { x: 220, y: -50 },
      { x: 0, y: 80 },
    ];
    expect(referenceIssues(doc, ref)).toEqual(['与「矩形槽」重叠']);
    const shape = buildPlan(doc, 'top').features.find((d) => d.feature.id === ref.id)?.instances[0]
      ?.shape;
    expect(shape?.filter((s) => s.k !== 'Z')).toHaveLength(3);
  });
});

describe('同名部件的重叠提示', () => {
  it('合成一条写明几个，不出现重复的提示', () => {
    const { doc, size, ref } = setup();
    for (let i = 0; i < 2; i++) {
      const other = createFeature('reference', size);
      other.placement = structuredClone(ref.placement);
      other.placement.x.offset = 40 * (i + 1);
      other.hidden = true;
      doc.features.push(other);
    }
    doc.features.push(ref);
    const issues = referenceIssues(doc, ref);
    expect(issues).toEqual(['与 2 个「参考物」重叠（已隐藏）']);
    expect(new Set(issues).size).toBe(issues.length);
  });
});
