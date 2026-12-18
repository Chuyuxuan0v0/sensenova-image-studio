import { expect } from '@playwright/test';
import { test } from './studio.mjs';

test('提示词聚焦时不显示内框，随可用宽度和内容伸缩', async ({ page }) => {
  const prompt = page.getByRole('textbox', { name: '提示词' });
  const bar = page.locator('.core').filter({ has: prompt });
  const border = () => bar.evaluate((el) => globalThis.getComputedStyle(el).borderColor);
  const height = () => prompt.evaluate((el) => el.clientHeight);
  const initialBorder = await border();
  await prompt.fill('梵高星空风格');
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveCSS('outline-style', 'none');
  await expect.poll(border).not.toBe(initialBorder);
  const singleLine = await height();

  await prompt.fill('星空'.repeat(20));
  await expect.poll(height).toBe(singleLine);
  await page.setViewportSize({ width: 360, height: 760 });
  await expect.poll(height).toBeGreaterThan(singleLine);
  expect(await prompt.evaluate((el) => el.scrollHeight)).toBe(await height());

  await prompt.fill('星空\n'.repeat(20));
  await expect.poll(height).toBe(200);
  await prompt.fill('星空');
  await expect.poll(height).toBe(singleLine);
  await prompt.blur();
  await expect.poll(border).toBe(initialBorder);
});
