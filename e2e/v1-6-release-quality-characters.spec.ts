import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const lighting = (page: Page) => page.evaluate(() => window.__RE_Z_E2E__?.getLighting());

async function pause(page: Page) {
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.mode)).toBe('PLAYING');
  await page.keyboard.press('p');
  await expect(page.getByTestId('btn-cycle-quality')).toBeVisible();
}

test('冷库和六个蒙皮实例完成预热后满足整帧预算', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.url()); });
  page.on('console', message => {
    if (message.type() === 'error' || /WebGL.*(?:INVALID_|GL_ERROR|CONTEXT_LOST)/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  const props = page.waitForResponse(response => response.url().endsWith('/props-pack.glb') && response.ok());
  await page.goto('/');
  await props;
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getCharacterStats())).toEqual({
    skinnedMeshes: 6, frustumCulledCount: 0,
  });
  await expect(page.getByTestId('loading-overlay')).toHaveCount(0);
  await expect.poll(() => lighting(page)).toMatchObject({ hasBlenderLevel: true, pointLights: 6, shadowLights: 1 });
  await pause(page);
  const stats = await page.evaluate(async () => {
    const start = performance.now();
    do {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    } while (performance.now() - start < 650);
    return window.__RE_Z_E2E__?.getPerfStats();
  });
  console.log('v1.6 R01', stats);
  expect(stats?.drawCalls).toBeGreaterThan(0);
  expect(stats?.drawCalls).toBeLessThan(100);
  expect(stats?.triangles).toBeGreaterThan(0);
  expect(stats?.triangles).toBeLessThan(150_000);
  expect(errors).toEqual([]);
});

test('画质联动后处理，低档跨刷新保留，切回高档恢复合成器', async ({ page }) => {
  await page.goto('/');
  const button = page.getByTestId('btn-cycle-quality');
  await pause(page);
  await expect(button).toHaveText('画面画质：高');
  await button.click();
  await expect(button).toHaveText('画面画质：中');
  await button.click();
  await expect(button).toHaveText('画面画质：低');
  await expect(page.getByTestId('btn-toggle-postfx')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => lighting(page), { timeout: 20_000 }).toMatchObject({ nativeToneMapping: 'aces', pointLights: 6, shadowLights: 1 });
  await page.reload();
  await expect(button).toHaveText('画面画质：低');
  await expect.poll(() => lighting(page), { timeout: 20_000 }).toMatchObject({ nativeToneMapping: 'aces' });
  await button.click();
  await expect(button).toHaveText('画面画质：高');
  await expect.poll(() => lighting(page), { timeout: 20_000 }).toMatchObject({ nativeToneMapping: 'disabled', pointLights: 6, shadowLights: 1 });
});

test('预热浮标不阻止开局，关卡和道具请求失败也能回退', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/(cold-storage-b2|props-pack)\.glb$/, async route => {
    await gate;
    await route.abort();
  });
  await page.goto('/');
  const overlay = page.getByTestId('loading-overlay');
  try {
    await expect(overlay).toHaveAttribute('data-ready', 'false');
    await expect(overlay).toHaveCSS('pointer-events', 'none');
    await pause(page);
  } finally {
    release();
  }
  await expect(overlay).toHaveCount(0);
  await expect.poll(() => lighting(page)).toMatchObject({ hasBlenderLevel: false });
});
