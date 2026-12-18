import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { test } from './studio.mjs';

const provider = '工作室中转';
const apiKey = 'test-local-key-only';
const endpoint = 'https://example.invalid/v1';
const model = 'studio-image-test';

async function openSettings(page) {
  await page.getByRole('button', { name: '接入设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '接入设置' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function createProvider(page) {
  const dialog = await openSettings(page);
  await dialog.getByRole('button', { name: '新建渠道' }).click();
  await dialog.getByLabel('渠道名称').fill(provider);
  await dialog.getByLabel('接入协议').selectOption('openai-chat');
  await dialog.getByLabel(/API Key$/).fill(apiKey);
  await dialog.getByLabel(/Base URL$/).fill(endpoint);
  await dialog.getByLabel(/自定义模型 ID/).fill(`${model}\nstudio-alternate`);
  await dialog.getByLabel('默认模型').selectOption(model);
  await dialog.getByRole('button', { name: '保存并使用' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: model })).toBeVisible();
}

test('新增渠道保存并使用，刷新后保留模型，副本不带密钥', async ({ page }) => {
  await createProvider(page);
  await page.reload();
  await expect(page.getByRole('button', { name: model })).toBeVisible();
  const dialog = await openSettings(page);
  await expect(dialog.getByLabel('渠道名称')).toHaveValue(provider);
  await expect(dialog.getByLabel('接入协议')).toHaveValue('openai-chat');
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue(apiKey);
  await expect(dialog.getByLabel(/Base URL$/)).toHaveValue(endpoint);
  await expect(dialog.getByLabel('默认模型')).toHaveValue(model);
  await dialog.getByRole('button', { name: '复制渠道' }).click();
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue('');
  await expect(dialog.getByLabel('默认模型')).toHaveValue(model);
  await expect(dialog.getByLabel('渠道名称')).toHaveValue(`${provider} 副本`);
  await dialog.getByLabel('渠道名称').fill('临时草稿');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: '取消' }).click();
  await expect(dialog.getByLabel('渠道名称')).toHaveValue('临时草稿');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: '放弃更改' }).click();
  await expect(page.getByRole('button', { name: model })).toBeVisible();
});

test('更换已保存地址时不沿用旧凭据，取消后仍保留原设置', async ({ page }) => {
  await createProvider(page);
  const dialog = await openSettings(page);
  await dialog.getByLabel(/Base URL$/).fill('https://new.example.invalid/v1');
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue('');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: '放弃更改' }).click();
  await openSettings(page);
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue(apiKey);
});

test('停用当前渠道会切换可用渠道，删除前需要确认', async ({ page }) => {
  await createProvider(page);
  const dialog = await openSettings(page);
  await dialog.getByRole('switch', { name: '启用渠道' }).click();
  await expect(dialog.getByRole('button', { name: '保存并使用' })).toBeDisabled();
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  const row = dialog.getByRole('navigation').getByRole('button', { name: new RegExp(provider) });
  await expect(row).toContainText('已停用');
  await page.reload();
  await expect(page.getByRole('button', { name: /U1\.6 Lite/ })).toBeVisible();
  await openSettings(page);
  await expect(row).toContainText('已停用');
  await row.click();
  await dialog.getByRole('button', { name: '删除渠道' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '删除渠道' }).click();
  await expect(row).toHaveCount(0);
});

test('配置导出不含密钥，导入创建独立渠道并保留原有密钥', async ({ page }) => {
  await createProvider(page);
  const dialog = await openSettings(page);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: '导出配置' }).click();
  const path = await (await download).path();
  const json = await readFile(path, 'utf8');
  expect(json).toContain(model);
  expect(json).not.toContain(apiKey);
  expect(json).not.toContain('"apiKey"');
  await dialog.locator('input[type=file]').setInputFiles(path);
  const rows = dialog.getByRole('navigation').getByRole('button', { name: new RegExp(provider) });
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: '未配置 Key' }).click();
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue('');
  await expect(dialog.getByLabel(/Base URL$/)).toHaveValue(endpoint);
  await expect(dialog.getByLabel('默认模型')).toHaveValue(model);
  await rows.filter({ hasText: '当前' }).click();
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue(apiKey);
});

test('窄屏可选择渠道、自动聚焦缺失项并保存', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const dialog = await openSettings(page);
  await expect(dialog.getByLabel(/API Key$/)).toBeFocused();
  await dialog.getByLabel('编辑渠道').selectOption('relay-openai');
  await dialog.getByLabel(/API Key$/).fill(apiKey);
  await dialog.getByRole('button', { name: '保存并使用' }).click();
  await expect(dialog.getByLabel(/Base URL$/)).toBeFocused();
  await dialog.getByLabel(/Base URL$/).fill(endpoint);
  await expect(dialog.getByRole('button', { name: '保存并使用' })).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: '保存并使用' }).click();
  await expect(dialog).toBeHidden();
  await openSettings(page);
  await expect(dialog.getByLabel('编辑渠道')).toHaveValue('relay-openai');
});

test('支持查询的渠道可从模型列表添加模型，地址变更后清空查询结果', async ({ page }) => {
  const dialog = await openSettings(page);
  const discover = dialog.getByRole('button', { name: '测试连接并获取模型' });
  await expect(discover).toHaveCount(0);
  await dialog.getByRole('button', { name: '新建渠道' }).click();
  await expect(discover).toBeDisabled();
  await dialog.getByLabel(/API Key$/).fill(apiKey);
  await dialog.getByLabel(/Base URL$/).fill(endpoint);
  await page.route('**/api/providers/models', (route) => route.fulfill({ json: { models: [model] } }));
  const request = page.waitForRequest('**/api/providers/models');
  await discover.click();
  expect((await request).postDataJSON()).toEqual({ protocol: 'openai-images', apiKey, baseUrl: endpoint });
  const results = dialog.getByLabel('从服务端添加模型');
  await results.selectOption(model);
  await expect(dialog.getByLabel('默认模型')).toHaveValue(model);
  await expect(dialog.getByLabel(/自定义模型 ID/)).toHaveValue(model);
  await dialog.getByLabel(/Base URL$/).fill('https://another.invalid/v1');
  await expect(results).toHaveCount(0);
});

test('配置写入不含密钥，写入失败后可直接重试', async ({ page }) => {
  const dialog = await openSettings(page);
  await dialog.getByLabel(/API Key$/).fill(apiKey);
  await page.route('**/api/providers', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    return route.fulfill({ status: 503, json: { error: '模拟写入失败' } });
  });
  const request = page.waitForRequest((req) => req.url().endsWith('/api/providers') && req.method() === 'PUT');
  const save = dialog.getByRole('button', { name: '保存并使用' });
  await save.click();
  expect((await request).postData()).not.toContain(apiKey);
  await expect(dialog.getByRole('alert')).toContainText('模拟写入失败');
  await expect(dialog.getByLabel(/API Key$/)).toHaveValue(apiKey);
  await page.unroute('**/api/providers');
  await save.click();
  await expect(dialog).toBeHidden();
});
