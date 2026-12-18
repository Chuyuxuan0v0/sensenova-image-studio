import { expect } from '@playwright/test';
import { test } from './studio.mjs';

test('U1.6 Lite 限单张，支持自修正和自定义尺寸，最多接收五张参考图', async ({ page }) => {
  await expect(page.getByRole('button', { name: /U1\.6 Lite/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /增加数量|减少数量/ })).toHaveCount(0);
  const params = page.getByTitle('打开参数');
  await params.click();
  const drawer = page.getByRole('complementary', { name: '生成参数' });
  await expect(drawer.getByRole('button', { name: '增加数量' })).toHaveCount(0);
  const correction = drawer.getByRole('switch', { name: /自修正/ });
  const initial = await correction.isChecked();
  await correction.click();
  await expect(correction).toBeChecked({ checked: !initial });
  const size = drawer.getByPlaceholder(/自定义/);
  await size.fill('1536x864');
  await size.blur();
  await drawer.getByRole('button', { name: '关闭参数' }).click();
  await expect(params).toContainText('1536×864');
  await params.click();
  await expect(size).toHaveValue('1536x864');
  await expect(correction).toBeChecked({ checked: !initial });
  await drawer.getByRole('button', { name: '关闭参数' }).click();

  await page.locator('#prompt-input').evaluate(async (input) => {
    const canvas = input.ownerDocument.createElement('canvas');
    canvas.width = canvas.height = 8;
    const image = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const clipboardData = new globalThis.DataTransfer();
    for (let n = 1; n <= 6; n++) {
      clipboardData.items.add(new File([image], `image-${n}.png`, { type: 'image/png' }));
    }
    input.dispatchEvent(new globalThis.ClipboardEvent('paste', { clipboardData, bubbles: true }));
  });
  await expect(page.getByRole('button', { name: /移除参考图/ })).toHaveCount(5);
  await expect(page.getByText('参考图 5/5', { exact: true })).toBeVisible();
});
