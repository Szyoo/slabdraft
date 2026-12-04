import { describe, expect, it } from 'vitest';
import { mirrorX } from '../../src/geometry/mirror';
import { createBoard } from '../../src/model/document';

describe('数据模型', () => {
  it('新建图纸有默认外形与四角', () => {
    const doc = createBoard();
    expect(doc.corners).toHaveLength(4);
    expect(doc.outline.kind).toBe('rect');
  });

  it('反面视图左右镜像', () => {
    expect(mirrorX(100, 1400)).toBe(1300);
  });
});

describe('旧文件升级', () => {
  it('燕尾槽换算为加强筋', async () => {
    const { migrateProject } = await import('../../src/model/migrate');
    const board = createBoard();
    const data = {
      version: 4,
      boards: [
        {
          ...board,
          outline: { kind: 'rect', width: 1200, depth: 750 },
          features: [
            {
              id: 'a',
              kind: 'dovetail',
              face: 'bottom',
              depth: 8,
              placement: {
                x: { from: 'left', offset: 300 },
                y: { from: 'back', offset: 60 },
                rotation: 0,
              },
              params: {
                direction: 'y',
                openWidth: 30,
                baseWidth: 40,
                stopStart: 30,
                stopEnd: 20,
                battenHeight: 25,
              },
            },
          ],
        },
      ],
    };
    const [f] = migrateProject(data).boards[0]?.features ?? [];
    expect(f?.kind).toBe('batten');
    if (f?.kind !== 'batten') throw new Error();
    expect(f.params).toEqual({ direction: 'y', length: 700, width: 40, symmetric: false });
    expect(f.placement.x).toEqual({ from: 'left', offset: 300 });
    expect(f.placement.y).toEqual({ from: 'front', offset: 380 });
  });
});

describe('升降桌架旧参数升级', () => {
  it('中心距与等距孔换算为外沿距与对称孔距', async () => {
    const { migrateProject } = await import('../../src/model/migrate');
    const board = createBoard();
    const old = {
      span: 1000,
      spanMin: 1000,
      spanMax: 1600,
      bracketLength: 600,
      bracketWidth: 60,
      frontGap: 50,
      columnOffset: 300,
      holeCount: 4,
      holePitch: 160,
      holeDiameter: 5,
      beamHoleOffset: 200,
    };
    const data = {
      version: 4,
      boards: [
        {
          ...board,
          features: [
            {
              id: 'l',
              kind: 'liftFrame',
              face: 'bottom',
              depth: 15,
              placement: board.features[0]?.placement,
              params: old,
            },
          ],
        },
      ],
    };
    const [f] = migrateProject(data).boards[0]?.features ?? [];
    if (f?.kind !== 'liftFrame') throw new Error();
    expect(f.params).toMatchObject({
      span: 1060,
      spanMin: 1060,
      spanMax: 1660,
      holeLineInset: 30,
      holeSpacings: [480, 160],
      beamHoleOffset: 200,
    });
    expect('frontGap' in f.params).toBe(false);
  });
});
