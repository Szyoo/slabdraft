import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('默认图纸渲染正反面视图与标题栏', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await expect(sheet.locator('svg')).toBeVisible();
  await expect(sheet).toContainText('正面');
  await expect(sheet).toContainText('反面（仰视）');
  await expect(sheet).toContainText('1400');
});

test('添加圆孔后出现标注，撤销后消失', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋圆孔' }).click();
  await expect(sheet).toContainText('Ø60 通');
  await page.waitForTimeout(600);
  await page.getByLabel('孔径 Ø').fill('35');
  await page.getByLabel('孔径 Ø').blur();
  await expect(sheet).toContainText('Ø35 通');
  // 等防抖记录历史后撤销
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: '撤销' }).click();
  await expect(sheet).toContainText('Ø60 通');
});

test('改为圆形外形后标注直径', async ({ page }) => {
  await page.getByRole('button', { name: '圆形' }).click();
  await expect(page.getByTestId('sheet')).toContainText('Ø700');
});

test('刷新后保留图纸', async ({ page }) => {
  await page.getByLabel('名称').first().fill('会议桌');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId('sheet')).toContainText('会议桌');
});

test('腰型槽改为开在桌沿，底面加加强筋与升降桌架', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋腰型槽' }).click();
  await page.getByLabel('位置').selectOption('front');
  await expect(sheet).toContainText('前沿腰型槽 宽30 深80 通');
  await page.getByRole('button', { name: '＋加强筋' }).click();
  await page.getByRole('spinbutton', { name: '长 mm', exact: true }).fill('500');
  await expect(sheet).toContainText('加强筋 500×40');
  await page.getByRole('button', { name: '＋升降桌架' }).click();
  await expect(sheet).toContainText('升降桌架 支架575×70');
  await page.getByRole('spinbutton', { name: '可调最大 mm', exact: true }).fill('1100');
  await expect(page.getByText('超出横梁可调范围')).toBeVisible();
});

test('新增桌板与隐藏反面视图', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋ 桌板' }).click();
  await page.getByLabel('名称').last().fill('侧柜面板');
  await expect(page.getByRole('button', { name: '侧柜面板' })).toBeVisible();
  await page.getByLabel('图纸上画反面视图').uncheck();
  await expect(sheet).not.toContainText('反面（仰视）');
  await page.getByRole('button', { name: '桌板 1' }).click();
  await expect(sheet).toContainText('反面（仰视）');
  await expect(page.getByRole('button', { name: /导出 PDF（2 页）/ })).toBeVisible();
});

test('拖动标签调整数值', async ({ page }) => {
  const label = page.locator('span.cursor-ew-resize', { hasText: '板厚' });
  const box = await label.boundingBox();
  if (!box) throw new Error('找不到板厚标签');
  await page.mouse.move(box.x + 5, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 25, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByLabel('板厚')).toHaveValue('35');
});

test('升降桌架按型号填入并可增删对称孔', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋升降桌架' }).click();
  await page.getByRole('spinbutton', { name: '侧支架总长 mm', exact: true }).fill('500');
  await expect(sheet).toContainText('升降桌架 支架500×70');
  await page.getByRole('button', { name: 'Pro / Max-D / Max' }).click();
  await expect(sheet).toContainText('升降桌架 支架575×70');
  await expect(sheet).toContainText('412.5');
  await expect(sheet).toContainText('12×螺丝孔');
  await page.getByRole('button', { name: '＋ 一对孔' }).click();
  await expect(sheet).toContainText('16×螺丝孔');
  await page.getByTitle('删除这对孔').first().click();
  await expect(sheet).toContainText('12×螺丝孔');
});

test('定位可开启居中，关闭后保持原位', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋圆孔' }).click();
  const cx = page.getByRole('checkbox', { name: '横向居中' });
  await expect(cx).not.toBeChecked();
  await cx.check();
  // 板宽 1400，居中后横向尺寸为 700
  await expect(sheet).toContainText('700');
  await expect(page.getByLabel('横向基准')).toHaveCount(0);
  await cx.uncheck();
  await expect(page.getByLabel('横向基准')).toHaveValue('left');
  await expect(page.getByRole('spinbutton', { name: '距离 mm' }).first()).toHaveValue('700');
});

test('图上添加尺寸后可点选删除', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  const outline = sheet.locator('.v .o').first();
  const box = await outline.boundingBox();
  if (!box) throw new Error('找不到外形');
  await page.getByRole('button', { name: '＋尺寸' }).click();
  // 依次点正面视图左下角、右下角
  await page.mouse.click(box.x + 1, box.y + box.height - 1);
  await page.mouse.click(box.x + box.width - 1, box.y + box.height - 1);
  await expect(page.getByTestId('manual-dim')).toHaveCount(1);
  // 第一次 Esc 结束这一串，第二次退出添加
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const dim = sheet.locator('[data-dim]:not([data-dim^="auto:"]) text').first();
  await expect(dim).toBeVisible();
  const tb = await dim.boundingBox();
  if (!tb) throw new Error('找不到尺寸文字');
  await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.getByRole('button', { name: '删除尺寸' }).click();
  await expect(page.getByTestId('manual-dim')).toHaveCount(0);
  await expect(sheet.locator('[data-dim]:not([data-dim^="auto:"])')).toHaveCount(0);
  // 自带尺寸也能点选删除，再全部恢复
  const n = await sheet.locator('[data-dim^="auto:top/outline:0"]').count();
  expect(n).toBe(1);
  const ob = await sheet.locator('[data-dim^="auto:top/outline:0"] text').boundingBox();
  if (!ob) throw new Error('找不到外形尺寸');
  await page.mouse.click(ob.x + ob.width / 2, ob.y + ob.height / 2);
  await page.keyboard.press('Delete');
  await expect(sheet.locator('[data-dim^="auto:top/outline:0"]')).toHaveCount(0);
  await expect(sheet.locator('[data-dim^="auto:bottom/outline:0"]')).toHaveCount(1);
  await page.getByRole('button', { name: '全部恢复' }).click();
  await expect(sheet.locator('[data-dim^="auto:top/outline:0"]')).toHaveCount(1);
});

test('一键清空部件尺寸并恢复', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  const autoDims = sheet.locator('[data-dim^="auto:"]');
  const base = await autoDims.count();
  await page.getByRole('button', { name: '＋圆孔' }).click();
  await expect(autoDims).toHaveCount(base + 4);
  await page.getByRole('button', { name: '清空这个部件的尺寸' }).click();
  await expect(autoDims).toHaveCount(base);
  await expect(sheet).toContainText('Ø60 通');
  await page.getByRole('button', { name: '恢复尺寸' }).click();
  await expect(autoDims).toHaveCount(base + 4);
});

test('尺寸端点可选在其他尺寸的尺寸界线上', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋尺寸' }).click();
  // 正面视图板宽尺寸的两条尺寸界线（取中段，避开板角吸附点）
  const ext = sheet.locator('[data-dim="auto:top/outline:0"] line.d');
  for (const i of [0, 1]) {
    const b = await ext.nth(i).boundingBox();
    if (!b) throw new Error('找不到尺寸界线');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.7);
  }
  await expect(page.getByTestId('manual-dim-value')).toHaveText('1400');
  await expect(page.getByTestId('manual-dim-value')).not.toHaveClass(/amber/);
});

test('连成一串的尺寸整串选中并拖动位置', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋腰型槽' }).click();
  await page.getByLabel('位置').selectOption('back');
  const chain = sheet.locator('[data-chain="top|edge-back"]');
  await expect(chain).toHaveCount(3);
  const t = await chain.first().locator('text').boundingBox();
  if (!t) throw new Error('找不到尺寸');
  const x = t.x + t.width / 2;
  const y = t.y + t.height / 2;
  await page.mouse.click(x, y);
  await expect(sheet.locator('.md.sel')).toHaveCount(3);
  const before = await chain.first().locator('line.d').last().boundingBox();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 20, { steps: 5 });
  await page.mouse.move(x, y + 40, { steps: 5 });
  await page.mouse.up();
  await expect
    .poll(async () => (await chain.first().locator('line.d').last().boundingBox())?.y ?? 0)
    .toBeGreaterThan((before?.y ?? 0) + 10);
  // 三段仍在同一条线上
  const ys = await Promise.all(
    [0, 1, 2].map(async (i) => (await chain.nth(i).locator('line.d').last().boundingBox())?.y),
  );
  expect(new Set(ys.map((v) => Math.round(v ?? 0))).size).toBe(1);
});

test('连接同步服务器后，本机改动上传，服务器上被别处改动后读进来', async ({ page }) => {
  // 页面请求被拦下，用内存里的假服务器代替（服务器本身的行为在单测里覆盖）
  let rev = 0;
  let project: unknown = null;
  await page.route('**/api/doc', async (route) => {
    const req = route.request();
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, if-match',
      'access-control-allow-methods': 'GET, PUT, OPTIONS',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'PUT') {
      if (req.headers()['if-match'] !== String(rev)) {
        return route.fulfill({ status: 412, headers: cors, json: { rev } });
      }
      project = JSON.parse(req.postData() ?? '{}').project;
      rev += 1;
      return route.fulfill({ headers: cors, json: { rev } });
    }
    return route.fulfill({ headers: cors, json: { rev, project } });
  });

  await page.getByRole('button', { name: '同步', exact: true }).click();
  await page.getByLabel('服务器地址').fill('https://sync.example.com');
  await page.getByLabel('令牌').fill('test-token-0123456789');
  await page.getByRole('button', { name: '连接', exact: true }).click();
  await expect(page.getByRole('button', { name: /已同步/ })).toBeVisible();
  expect(rev).toBe(1);

  // 本机改动自动上传
  await page.getByLabel('名称').first().fill('同步测试板');
  await expect.poll(() => JSON.stringify(project).includes('同步测试板')).toBe(true);

  // 另一台设备改了：回到窗口时读进来
  const p = JSON.parse(JSON.stringify(project));
  p.boards[0].title.name = '来自另一台';
  project = p;
  rev += 1;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByLabel('名称').first()).toHaveValue('来自另一台');
});

test('加参考物，画出占地范围并提示与圆孔重叠', async ({ page }) => {
  await page.getByRole('button', { name: '＋圆孔' }).click();
  await page.getByRole('button', { name: '＋参考物' }).click();
  await page.getByPlaceholder('参考物').fill('显示器底座');
  await expect(page.getByTestId('sheet').locator('svg')).toContainText('显示器底座 参考 300×220');
  await page.getByLabel('参考物形状').selectOption('polygon');
  await expect(page.getByLabel('删除第 4 个点')).toBeVisible();
  await expect(page.getByTestId('ref-issues')).toBeVisible();
});

test('连续尺寸拆出点中的一道，引出文字可拖动，部件可隐藏', async ({ page }) => {
  const sheet = page.getByTestId('sheet');
  await page.getByRole('button', { name: '＋腰型槽' }).click();
  await page.getByLabel('位置').selectOption('back');
  const chain = sheet.locator('[data-chain="top|edge-back"]');
  await expect(chain).toHaveCount(3);
  const t = await chain.nth(1).locator('text').boundingBox();
  if (!t) throw new Error('找不到尺寸');
  await page.mouse.click(t.x + t.width / 2, t.y + t.height / 2);
  await page.getByRole('button', { name: '拆出这一道' }).click();
  await expect(chain).toHaveCount(2);
  await expect(sheet.locator('.md.sel')).toHaveCount(1);

  // 拖动引出文字
  const co = sheet.locator('[data-callout^="top/"]').first();
  const box = await co.locator('text').boundingBox();
  if (!box) throw new Error('找不到引出文字');
  const before = Number(await co.getAttribute('data-ex'));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 10, { steps: 5 });
  await page.mouse.move(x + 60, y + 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await co.getAttribute('data-ex'))).toBeGreaterThan(before);
  await page.getByRole('button', { name: '复位标注' }).click();
  await expect.poll(async () => Number(await co.getAttribute('data-ex'))).toBeCloseTo(before, 1);

  // 隐藏部件：图上不再有它和它的尺寸
  await page.getByRole('button', { name: /^隐藏「/ }).click();
  await expect(sheet.locator('[data-callout^="top/"]')).toHaveCount(0);
  await expect(chain).toHaveCount(0);
  await page.getByRole('button', { name: /^显示「/ }).click();
  await expect(sheet.locator('[data-callout^="top/"]')).toHaveCount(1);
});

test('同名参考物重叠时，从圆孔切到参考物，面板完整切换', async ({ page }) => {
  await page.getByRole('button', { name: '＋圆孔' }).click();
  await page.getByText('沉头', { exact: true }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '＋参考物' }).click();
  await page.getByRole('spinbutton', { name: /宽/ }).last().fill('340');
  await expect(page.getByTestId('ref-issues')).toContainText('与 2 个「参考物」重叠');
  const items = page.locator('ul.my-2 li > button:first-child');
  await items.nth(0).click();
  await expect(page.getByText('孔径 Ø')).toBeVisible();
  await items.nth(3).click();
  await expect(page.getByLabel('参考物形状')).toBeVisible();
  await expect(page.getByText('孔径 Ø')).toHaveCount(0);
  await expect(page.getByPlaceholder('参考物')).toBeVisible();
});
