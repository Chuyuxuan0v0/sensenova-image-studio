import { expect } from '@playwright/test';
import { test } from './studio.mjs';

test('旧版自定义模型与密钥迁移，开历史分支后使用原模型', async ({ page }) => {
  await page.evaluate(() => {
    for (const key of ['providerKeys.v1', 'modelParams']) globalThis.localStorage.removeItem('studio.' + key);
    globalThis.localStorage.setItem(
      'studio.channelConfigs',
      JSON.stringify({ sensenova: { customModel: 'custom-old', apiKey: 'old-local-test-key' } }),
    );
    globalThis.localStorage.setItem('studio.modelByChannel', JSON.stringify({ sensenova: 'sensenova-u1.5-lite' }));
  });
  await page.route('**/api/projects/p1/tree', (route) =>
    route.fulfill({
      json: {
        tree: [
          {
            id: 'n1',
            model: 'sensenova-u1.6-lite',
            protocol: 'sensenova',
            provider: 'sensenova',
            prompt: 'history',
            params: { size: 'auto' },
            mode: 'generate',
            created: '2026-01-01T00:00:00Z',
          },
        ],
      },
    }),
  );
  await page.reload();
  await expect(page.getByRole('button', { name: /custom-old/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /custom-old/ })).toBeVisible();
  await page.getByRole('button', { name: '基于此编辑' }).first().click({ force: true });
  await expect(page.getByRole('button', { name: /U1\.6 Lite/ })).toBeVisible();
  await page.route('**/generate', (route) => route.fulfill({ status: 400, json: { error: 'mock' } }));
  const request = page.waitForRequest('**/generate');
  await page.getByRole('button', { name: '开始编辑' }).click();
  expect((await request).postDataJSON()).toMatchObject({
    apiKey: 'old-local-test-key',
    model: 'sensenova-u1.6-lite',
    params: { n: 1, self_correction: true },
    refs: [{ nodeId: 'n1' }],
  });
});

test('同一协议下按渠道与模型隔离画质，切回原模型能恢复', async ({ page }) => {
  const picker = page.locator('button[aria-expanded][title*=" · "]').first();
  const dialog = page.getByRole('dialog', { name: '选择模型' });
  async function switchTo(channel, id) {
    await picker.click();
    await dialog.getByRole('button', { name: channel }).first().click();
    await dialog.getByRole('button', { name: id }).click();
  }
  await switchTo('GI GPT Image', 'gpt-image-2.5-sunburst');
  await page.getByTitle('打开参数').click();
  await page.getByRole('button', { name: '最高', exact: true }).click();
  await page.getByRole('button', { name: '关闭参数' }).click();
  await expect(page.getByTitle('打开参数')).toContainText('max');
  await switchTo('中转 · Images 协议', 'gpt-image-2.5-sunburst');
  await expect(page.getByTitle('打开参数')).not.toContainText('max');
  await switchTo('GI GPT Image', 'gpt-image-1-mini');
  await expect(page.getByTitle('打开参数')).not.toContainText('max');
  await switchTo('GI GPT Image', 'gpt-image-2.5-sunburst');
  await expect(page.getByTitle('打开参数')).toContainText('max');
});

test('输入模型 ID 时保留当前选择，确认后持久化', async ({ page }) => {
  const model = page.getByRole('button', { name: /SN U1\.6 Lite/ });
  await model.click();
  await page.getByLabel('搜索或添加模型').fill('example-image-v2');
  await expect(model).toBeVisible();
  await page.getByRole('button', { name: '添加并使用' }).click();
  await expect(page.getByRole('button', { name: /SN example-image-v2/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /SN example-image-v2/ })).toBeVisible();
});

test('生成记录展示当前项目任务', async ({ page }) => {
  await page.route('**/tasks', (route) =>
    route.fulfill({
      json: {
        tasks: [
          {
            id: 1,
            status: 'failed',
            model: 'sensenova-u1.6-lite',
            statusCode: 429,
            nodeIds: [],
            createdAt: new Date().toISOString(),
          },
        ],
      },
    }),
  );
  await page.getByRole('button', { name: '生成记录' }).click();
  await expect(page.getByRole('dialog', { name: '生成记录' })).toContainText('429');
});
