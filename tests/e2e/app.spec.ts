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
