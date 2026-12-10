import { describe, expect, it } from 'vitest';
import { placeDims } from '../../src/dimension';
import { parseProject, rasterDpi } from '../../src/export';
import { createFeature } from '../../src/features';
import { createBoard, createProject } from '../../src/model/document';
import { paperToBoard, profileGroups, renderSheet } from '../../src/sheet';
import { buildPlan, chainManual } from '../../src/views/plan';
import { manualValue, resolveManual, snapTargets, targetMap } from '../../src/views/snaps';

const size = { width: 1400, depth: 700 };

describe('标注', () => {
  it('连续尺寸共用一层，且比等长的总尺寸靠里', () => {
    const placed = placeDims([
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 1000, y: 0 }, side: 'below' },
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 }, side: 'below', chain: 'c' },
      { axis: 'x', p1: { x: 400, y: 0 }, p2: { x: 1000, y: 0 }, side: 'below', chain: 'c' },
    ]);
    expect(placed.map((d) => d.tier)).toEqual([0, 0, 1]);
  });

  it('去重并按长度分层', () => {
    const placed = placeDims([
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 500, y: 0 }, side: 'above' },
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 200, y: 0 }, side: 'above' },
      { axis: 'x', p1: { x: 0, y: 10 }, p2: { x: 200, y: 10 }, side: 'above' },
      { axis: 'x', p1: { x: 0, y: 0 }, p2: { x: 0, y: 0 }, side: 'above' },
    ]);
    expect(placed.map((d) => d.tier)).toEqual([0, 1]);
    expect(placed[0]?.p2.x).toBe(200);
  });
});

describe('平面视图', () => {
  it('反面视图镜像，右侧定位从反面看在左侧', () => {
    const doc = createBoard();
    const f = createFeature('hole', size);
    f.face = 'bottom';
    f.placement = {
      x: { from: 'right', offset: 100 },
      y: { from: 'front', offset: 100 },
      rotation: 0,
    };
    doc.features = [f];
    const bottom = buildPlan(doc, 'bottom');
    expect(bottom.features[0]?.instances[0]?.origin).toEqual({ x: 100, y: 100 });
    const xDim = bottom.dims.find((d) => d.side === 'above');
    expect(xDim?.p1.x).toBe(0);
    // 反面特征在正面视图中为虚线，且不在正面标注
    const top = buildPlan(doc, 'top');
    expect(top.features[0]?.visible).toBe(false);
    expect(top.dims.filter((d) => d.side === 'above')).toHaveLength(0);
  });
});

describe('桌沿开口的连续尺寸', () => {
  it('沿后边依次标出板端、开口与间隔', () => {
    const doc = createBoard();
    doc.outline = { kind: 'rect', width: 1200, depth: 750 };
    const t = createFeature('trapezoid', { width: 1200, depth: 750 });
    if (t.kind !== 'trapezoid') throw new Error();
    t.params = { width1: 60, width2: 50, height: 10 };
    t.placement.x = { from: 'left', offset: 300 };
    t.array = { countX: 2, countY: 1, pitchX: 400, pitchY: 0 };
    doc.features = [t];
    const chain = buildPlan(doc, 'top')
      .dims.filter((d) => d.chain === 'edge-back')
      .map((d) => Math.abs(d.p2.x - d.p1.x));
    expect(chain).toEqual([270, 60, 340, 60, 470]);
  });
});

describe('图纸', () => {
  it('不画反面视图时只有正面', () => {
    const doc = createBoard();
    doc.showBottom = false;
    const svg = renderSheet(doc).svg;
    expect(svg).toContain('正面');
    expect(svg).not.toContain('反面（仰视）');
  });

  it('生成 SVG 并选出合适比例', () => {
    const doc = createBoard();
    doc.features = (['hole', 'trapezoid', 'batten', 'liftFrame'] as const).map((k) =>
      createFeature(k, size),
    );
    doc.title.name = '书桌 <A>';
    const sheet = renderSheet(doc);
    expect(sheet.svg.startsWith('<svg')).toBe(true);
    expect(sheet.svg).toContain('书桌 &lt;A&gt;');
    expect(sheet.svg).toContain('加强筋 560×40');
    expect(sheet.svg).toContain('升降桌架 支架575×70');
    expect(sheet.svg).toContain('1250（可调 975–1645）');
    expect(sheet.svg).toContain('12×螺丝孔');
    expect(sheet.svg).toContain('412.5');
    expect(sheet.scale).toBeGreaterThanOrEqual(10);
    expect(sheet.scale).toBeLessThanOrEqual(20);
  });

  it('A3 比 A4 比例更大', () => {
    const doc = createBoard();
    const a4 = renderSheet(doc).scale;
    doc.title.paper = 'A3';
    expect(renderSheet(doc).scale).toBeLessThan(a4);
  });

  it('相同剖面的边合并', () => {
    const doc = createBoard();
    doc.edges.front = { kind: 'roundTop', r: 5 };
    expect(profileGroups(doc).map((g) => g.label)).toEqual(['前边', '后/左/右边']);
  });
});

describe('升降桌架只在反面视图', () => {
  it('正面不画，反面镜像后标注近侧支架', () => {
    const doc = createBoard();
    const f = createFeature('liftFrame', size);
    if (f.kind !== 'liftFrame') throw new Error();
    f.params.span = 1100;
    doc.features = [f];
    expect(buildPlan(doc, 'top').features).toHaveLength(0);
    const bottom = buildPlan(doc, 'bottom');
    const above = bottom.dims
      .filter((d) => d.side === 'above')
      .map((d) => Math.abs(d.p2.x - d.p1.x));
    expect(above).toContain(150);
    expect(above).toContain(1100);
  });
});

describe('项目文件', () => {
  it('v2 的桌腿升级为升降桌架', () => {
    const v2 = {
      ...createBoard(),
      version: 2,
      features: [
        {
          id: 'l1',
          kind: 'leg',
          face: 'bottom',
          placement: {
            x: { from: 'left', offset: 120 },
            y: { from: 'front', offset: 80 },
            rotation: 0,
          },
          params: { shape: 'rect', sizeX: 60, sizeY: 60, layout: 'corners' },
        },
      ],
    };
    const project = parseProject(JSON.stringify(v2));
    expect(project.version).toBe(4);
    expect(project.boards[0]?.features[0]).toMatchObject({
      kind: 'liftFrame',
      // 桌腿中心距左右边 120，换算为支架外沿距 1400 - 240 + 70
      params: { span: 1230 },
    });
  });

  it('v1 的边缘缺口升级为桌沿矩形槽', () => {
    const v1 = {
      ...createBoard(),
      version: 1,
      features: [
        {
          id: 'n1',
          kind: 'notch',
          face: 'through',
          placement: {
            x: { from: 'center', offset: 0 },
            y: { from: 'back', offset: 0 },
            rotation: 0,
          },
          params: { side: 'back', width: 120, depth: 50, cornerRadius: 10 },
        },
      ],
    };
    const project = parseProject(JSON.stringify(v1));
    expect(project.boards).toHaveLength(1);
    expect(project.boards[0]?.showBottom).toBe(true);
    expect(project.boards[0]?.features[0]).toMatchObject({
      kind: 'rectCut',
      edge: 'back',
      params: { width: 120, height: 50, cornerRadius: 10 },
    });
  });

  it('多块桌板的项目保存后可以读回', () => {
    const project = createProject();
    const second = createBoard();
    second.showBottom = false;
    second.features = [createFeature('slot', size)];
    project.boards.push(second);
    expect(parseProject(JSON.stringify(project))).toEqual(project);
  });

  it('拒绝无效文件', () => {
    expect(() => parseProject('{')).toThrow('JSON');
    expect(() => parseProject('{"version":99}')).toThrow('版本');
  });
});

describe('自定义尺寸', () => {
  it('按视图加入尺寸，反面镜像', () => {
    const doc = createBoard();
    doc.dimensions = [
      { id: 'm1', view: 'top', from: { x: 0, y: 700 }, to: { x: 300, y: 650 }, offset: 0 },
      {
        id: 'm2',
        view: 'bottom',
        from: { x: 100, y: 0 },
        to: { x: 100, y: 200 },
        offset: 0,
        text: 'A',
      },
    ];
    const top = buildPlan(doc, 'top');
    expect(top.dims.find((d) => d.chain === 'manual-m1')).toMatchObject({
      axis: 'x',
      side: 'above',
    });
    expect(top.dims.some((d) => d.chain === 'manual-m2')).toBe(false);
    const m2 = buildPlan(doc, 'bottom').dims.find((d) => d.chain === 'manual-m2');
    // 反面视图左右镜像：板面 x=100 在视图 x=1300，靠右
    expect(m2).toMatchObject({ axis: 'y', side: 'right', text: 'A' });
    expect(m2?.p1.x).toBe(1300);
  });

  it('引用对象上的点或线，对象移动后尺寸跟着变；对象删除后留在原位', () => {
    const doc = createBoard();
    const hole = createFeature('hole', size);
    hole.id = 'h';
    hole.placement.x = { from: 'left', offset: 300 };
    doc.features = [hole];
    const keys = snapTargets(doc, 'top').map((t) => t.key);
    // 板左边是竖线，孔心是点
    const leftEdge = snapTargets(doc, 'top').find(
      (t) =>
        t.key.startsWith('o:l') && t.geom.kind === 'line' && t.geom.a.x === 0 && t.geom.b.x === 0,
    );
    expect(leftEdge).toBeDefined();
    expect(keys).toContain('f:h:0:c');
    const md = {
      id: 'm',
      view: 'top' as const,
      a: { key: leftEdge?.key ?? '', t: 0.5 },
      b: { key: 'f:h:0:c' },
      from: { x: 0, y: 350 },
      to: { x: 300, y: 640 },
      offset: 0,
    };
    let r = resolveManual(md, targetMap(doc, 'top'));
    expect(r).toMatchObject({ axis: 'x', axisLocked: true, detached: false });
    expect(manualValue(r)).toBe(300);
    hole.placement.x.offset = 450;
    r = resolveManual(md, targetMap(doc, 'top'));
    expect(manualValue(r)).toBe(450);
    doc.features = [];
    r = resolveManual(md, targetMap(doc, 'top'));
    expect(r.detached).toBe(true);
    expect(manualValue(r)).toBe(300);
  });

  it('图纸给出吸附目标与视图位置，可换回板面坐标', () => {
    const doc = createBoard();
    const sheet = renderSheet(doc);
    const v = sheet.views.find((x) => x.face === 'bottom');
    const corner = sheet.snaps.find((s) => s.face === 'bottom' && s.key === 'o:p0');
    expect(v && corner?.geom.kind === 'point').toBe(true);
    if (!v || corner?.geom.kind !== 'point') return;
    const b = paperToBoard(v, corner.geom.p);
    expect(Math.round(b.x)).toBe(0);
    expect(Math.round(b.y)).toBe(0);
  });
});

describe('导出标注倍率', () => {
  it('标注按倍率缩小，位图分辨率相应提高并受画布上限约束', () => {
    const doc = createBoard();
    expect(renderSheet(doc, 1 / 7).svg).toContain('--u:0.143');
    const a3 = { width: 420, height: 297 };
    expect(rasterDpi(a3, 1)).toBe(300);
    expect(rasterDpi(a3, 2)).toBe(600);
    const hi = rasterDpi(a3, 7);
    expect(hi).toBeGreaterThan(600);
    const px = (a3.width / 25.4) * hi * ((a3.height / 25.4) * hi);
    expect(px).toBeLessThanOrEqual(1e8);
  });
});

describe('部件线条颜色', () => {
  it('部件设了颜色时其线条用该颜色，非法值忽略', () => {
    const doc = createBoard();
    const f = createFeature('liftFrame', size);
    f.color = '#dc2626';
    const g = createFeature('batten', size);
    g.color = 'red;}</style>';
    doc.features.push(f, g);
    const svg = renderSheet(doc).svg;
    expect(svg).toContain('style="--c:#dc2626"');
    expect(svg).not.toContain('</style>"');
    expect(svg.match(/--c:/g)).toHaveLength(1);
  });
});

describe('连续尺寸', () => {
  it('首尾相接的自定义尺寸连成一条，跨过它们的总尺寸单独一层', () => {
    const it = (id: string, a: number, b: number, axis: 'x' | 'y' = 'x') => ({
      md: { id, view: 'top' as const, from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, offset: 0 },
      axis,
      p1: { x: a, y: 0 },
      p2: { x: b, y: 5 },
    });
    const groups = chainManual([
      it('a', 0, 31),
      it('c', 41, 72),
      it('b', 31, 41),
      it('all', 0, 180),
      it('v', 0, 31, 'y'),
    ]);
    const ids = groups.map((g) => g.map((m) => m.md.id).join(','));
    expect(ids).toContain('a,b,c');
    expect(ids).toContain('all');
    expect(groups).toHaveLength(3);
  });

  it('同一串自定义尺寸画在同一道尺寸线上', () => {
    const doc = createBoard();
    const at = (x: number) => ({ x, y: 700 });
    doc.dimensions = [
      { id: 'a', view: 'top', from: at(0), to: at(300), offset: 0, axis: 'x' },
      { id: 'b', view: 'top', from: at(300), to: at(700), offset: 0, axis: 'x' },
    ];
    const svg = renderSheet(doc).svg;
    const ys = ['a', 'b'].map((id) => {
      const g = svg.match(new RegExp(`data-dim="${id}"[^>]*>(.*?)</g>`))?.[1] ?? '';
      return g.match(/<line class="d" x1="[^"]+" y1="([^"]+)" x2="[^"]+" y2="\1"/)?.[1];
    });
    expect(ys[0]).toBeDefined();
    expect(ys[0]).toBe(ys[1]);
  });
});

describe('部件自带尺寸', () => {
  it('图上删除后按标识隐藏，可恢复', () => {
    const doc = createBoard();
    const f = createFeature('hole', size);
    doc.features.push(f);
    const keys = buildPlan(doc, 'top').dims.flatMap((d) => (d.key ? [d.key] : []));
    expect(keys).toContain(`top/${f.id}:0`);
    doc.hiddenDims = [`top/${f.id}:0`, 'top/outline:0'];
    const after = buildPlan(doc, 'top').dims.map((d) => d.key);
    expect(after).not.toContain(`top/${f.id}:0`);
    expect(after).not.toContain('top/outline:0');
    expect(after).toContain(`top/${f.id}:1`);
    // 反面视图的外形尺寸不受影响
    expect(buildPlan(doc, 'bottom').dims.map((d) => d.key)).toContain('bottom/outline:0');
    expect(renderSheet(doc).svg).toContain(`data-dim="auto:top/${f.id}:1"`);
  });

  it('可一键清空某个部件的尺寸，桌沿开口也不进连续尺寸', () => {
    const doc = createBoard();
    const f = createFeature('liftFrame', size);
    const s = createFeature('slot', size);
    s.edge = 'back';
    doc.features.push(f, s);
    const count = () =>
      [...buildPlan(doc, 'bottom').dims, ...buildPlan(doc, 'top').dims].filter((d) =>
        d.key?.includes(`/${f.id}:`),
      ).length;
    const edgeDims = () => buildPlan(doc, 'top').dims.filter((d) => d.chain === 'edge-back').length;
    expect(count()).toBeGreaterThan(5);
    expect(edgeDims()).toBe(3);
    f.hideDims = true;
    s.hideDims = true;
    expect(count()).toBe(0);
    expect(edgeDims()).toBe(0);
    // 引出标注保留
    expect(renderSheet(doc).svg).toContain('螺丝孔');
  });

  it('桌架尺寸可改标在右侧', () => {
    const doc = createBoard();
    const f = createFeature('liftFrame', size);
    doc.features.push(f);
    const sidesOf = () =>
      buildPlan(doc, 'bottom')
        .dims.filter((d) => d.key?.startsWith(`bottom/${f.id}`) && d.axis === 'y')
        .map((d) => d.side);
    expect(sidesOf().filter((s) => s === 'left').length).toBeGreaterThan(1);
    f.dimSide = 'right';
    const r = sidesOf();
    expect(r.filter((s) => s === 'right').length).toBeGreaterThan(1);
    expect(r.filter((s) => s === 'left')).toHaveLength(1);
  });
});

describe('接在尺寸界线上', () => {
  it('图上尺寸界线可吸附，引用后跟着那道尺寸量到的点走', () => {
    const doc = createBoard();
    const f = createFeature('hole', size);
    f.placement.x = { from: 'left', offset: 700 };
    doc.features.push(f);
    const sheet = renderSheet(doc);
    const keys = sheet.snaps.map((s) => s.key);
    expect(keys).toContain('ad:top/outline:0:1');
    expect(keys).toContain(`ad:top/${f.id}:0:2`);
    // 从板宽尺寸的左界线量到圆孔定位尺寸的界线
    const z = { x: 0, y: 0 };
    doc.dimensions = [
      {
        id: 'm1',
        view: 'top',
        a: { key: 'ad:top/outline:0:1', t: 0 },
        b: { key: `ad:top/${f.id}:0:2`, t: 0 },
        from: z,
        to: z,
        offset: 0,
      },
      // 接在 m1 的终点上
      {
        id: 'm2',
        view: 'top',
        a: { key: 'md:m1:b', t: 0 },
        b: { key: 'ad:top/outline:0:2', t: 0 },
        from: z,
        to: z,
        offset: 0,
      },
    ];
    const plan = buildPlan(doc, 'top');
    const m1 = plan.manual.m1;
    const m2 = plan.manual.m2;
    expect(m1 && manualValue(m1)).toBe(700);
    expect(m2 && manualValue(m2)).toBe(700);
    expect(m1?.detached || m2?.detached).toBe(false);
    f.placement.x.offset = 400;
    const p2 = buildPlan(doc, 'top');
    expect(p2.manual.m1 && manualValue(p2.manual.m1)).toBe(400);
    expect(p2.manual.m2 && manualValue(p2.manual.m2)).toBe(1000);
    expect(renderSheet(doc).snaps.map((s) => s.key)).toContain('md:m1:b');
  });
});

describe('贴着对象的尺寸', () => {
  it('尺寸线画在被量点旁边，不占板外的层，一串对齐', () => {
    const doc = createBoard();
    doc.dimensions = [
      {
        id: 'a',
        view: 'top',
        from: { x: 100, y: 600 },
        to: { x: 200, y: 600 },
        offset: 0,
        axis: 'x',
      },
      {
        id: 'b',
        view: 'top',
        from: { x: 200, y: 650 },
        to: { x: 300, y: 650 },
        offset: 0,
        axis: 'x',
      },
    ];
    const out = buildPlan(doc, 'top');
    const above = out.margin.above;
    for (const d of doc.dimensions) d.near = 'b';
    const plan = buildPlan(doc, 'top');
    const near = plan.dims.filter((d) => d.manualId);
    expect(near.every((d) => d.near && d.side === 'below' && d.nearRef === 600)).toBe(true);
    // 板外不再为它们留层
    expect(plan.margin.above).toBeLessThan(above);
    // 尺寸线在两点下方，不在板外
    const svg = renderSheet(doc).svg;
    const ys = ['a', 'b'].map(
      (id) =>
        svg
          .match(new RegExp(`data-dim="${id}"[^>]*>(.*?)</g>`))?.[1]
          ?.match(/<line class="d" x1="[^"]+" y1="([^"]+)" x2="[^"]+" y2="\1"/)?.[1],
    );
    expect(ys[0]).toBeDefined();
    expect(ys[0]).toBe(ys[1]);
  });
});

describe('自带尺寸贴着部件画', () => {
  it('部件整体贴着画，单道可改回板外或换侧', () => {
    const doc = createBoard();
    const f = createFeature('hole', size);
    f.placement.x = { from: 'left', offset: 350 };
    f.placement.y = { from: 'back', offset: 60 };
    doc.features.push(f);
    const mine = () => buildPlan(doc, 'top').dims.filter((d) => d.key?.startsWith(`top/${f.id}:`));
    expect(mine().every((d) => !d.near)).toBe(true);
    f.dimNear = true;
    const near = mine();
    expect(near.every((d) => d.near)).toBe(true);
    // 横向定位尺寸画在孔的高度、朝板中间一侧，从左边量起的点挪到同一高度
    const x = near.find((d) => d.axis === 'x');
    expect(x?.side).toBe('below');
    expect(x?.nearRef).toBe(640);
    expect(x?.p1.y).toBe(640);
    doc.dimNear = { [`top/${f.id}:0`]: 'out' };
    expect(mine().find((d) => d.key === `top/${f.id}:0`)?.near).toBeFalsy();
    doc.dimNear = { [`top/${f.id}:0`]: 'a' };
    expect(mine().find((d) => d.key === `top/${f.id}:0`)?.side).toBe('above');
  });

  it('同一处贴着画的几道尺寸分层排开', () => {
    const doc = createBoard();
    const f = createFeature('liftFrame', size);
    f.dimNear = true;
    doc.features.push(f);
    const svg = renderSheet(doc);
    expect(svg.svg).toContain('575');
    const plan = buildPlan(doc, 'bottom');
    const ys = plan.dims.filter((d) => d.near && d.axis === 'y' && d.side === 'right');
    expect(new Set(ys.map((d) => d.tier)).size).toBeGreaterThan(2);
  });
});

describe('拖动尺寸位置', () => {
  it('尺寸线画在拖到的位置，拖到板外时撑开边距', () => {
    const doc = createBoard();
    const at = (x: number) => ({ x, y: 700 });
    doc.dimensions = [
      { id: 'a', view: 'top', from: at(0), to: at(300), offset: 0, axis: 'x', at: 400 },
      { id: 'b', view: 'top', from: at(300), to: at(700), offset: 0, axis: 'x', at: 400 },
    ];
    const plan = buildPlan(doc, 'top');
    const md = plan.dims.filter((d) => d.manualId);
    expect(md.every((d) => d.fixedAt === 400 && d.tier === 0)).toBe(true);
    expect(plan.reach.above).toBe(0);
    for (const d of doc.dimensions) d.at = 900;
    expect(buildPlan(doc, 'top').reach.above).toBe(200);
    const svg = renderSheet(doc).svg;
    expect(svg).toContain('data-chain="top|manual-a"');
  });

  it('自带尺寸按标识记住拖到的位置', () => {
    const doc = createBoard();
    doc.dimAt = { 'top/outline:0': 350 };
    const d = buildPlan(doc, 'top').dims.find((x) => x.key === 'top/outline:0');
    expect(d?.fixedAt).toBe(350);
  });
});

describe('贯穿部件两面标注', () => {
  it('贯穿的圆孔在正面、反面视图都有引出标注和定位尺寸，只开在一面的不重复', () => {
    const doc = createBoard();
    const f = createFeature('hole', size);
    f.face = 'through';
    doc.features.push(f);
    for (const face of ['top', 'bottom'] as const) {
      const plan = buildPlan(doc, face);
      expect(plan.callouts.some((c) => c.text.includes('Ø60 通'))).toBe(true);
      expect(plan.dims.filter((d) => d.key?.startsWith(`${face}/${f.id}:`))).toHaveLength(2);
    }
    f.face = 'top';
    expect(buildPlan(doc, 'bottom').callouts.some((c) => c.text.includes('Ø'))).toBe(false);
  });
});
