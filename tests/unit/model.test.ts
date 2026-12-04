import { describe, expect, it } from 'vitest';
import { mirrorX } from '../../src/geometry/mirror';
import { createDocument } from '../../src/model/document';

describe('数据模型', () => {
  it('新建图纸有默认外形与四角', () => {
    const doc = createDocument();
    expect(doc.corners).toHaveLength(4);
    expect(doc.outline.kind).toBe('rect');
  });

  it('反面视图左右镜像', () => {
    expect(mirrorX(100, 1400)).toBe(1300);
  });
});
