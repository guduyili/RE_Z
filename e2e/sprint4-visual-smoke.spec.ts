import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const fatalWebGl = /webgl(?:2)?[^\n]*(?:error|failed|invalid|lost|unsupported|unavailable)|context lost|gl_invalid|shader error|framebuffer incomplete/i;
const hideHud = '.game-hud, .game-dev, .game-modal, .hud-toast { visibility: hidden !important; }';

async function snapshot(page: Page) {
  return page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot());
}

async function lighting(page: Page) {
  return page.evaluate(() => window.__RE_Z_E2E__?.getLighting());
}

async function explore(page: Page, x: number, z: number, prompt: string, yaw = 0) {
  await page.evaluate(([x, z, yaw]) => window.__RE_Z_E2E__?.teleport(x, z, yaw), [x, z, yaw] as const);
  await expect(page.getByTestId('hud-interaction')).toContainText(prompt);
}

async function canvasSample(page: Page) {
  const png = await page.locator('#game-viewport canvas').screenshot({ style: hideHud });
  const metrics = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const pixels = document.createElement('canvas');
    pixels.width = 72;
    pixels.height = 40;
    const context = pixels.getContext('2d');
    if (!context) throw new Error('无法对巡检画面采样');
    context.drawImage(image, 0, 0, pixels.width, pixels.height);
    const rgba = context.getImageData(0, 0, pixels.width, pixels.height).data;
    const luminance: number[] = [];
    for (let i = 0; i < rgba.length; i += 4) {
      const [r = 0, g = 0, b = 0] = rgba.subarray(i, i + 3);
      luminance.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
    }
    luminance.sort((a, b) => a - b);
    return {
      width: image.naturalWidth, height: image.naturalHeight,
      spread: (luminance.at(Math.floor(luminance.length * 0.95)) ?? 0) - (luminance.at(Math.floor(luminance.length * 0.1)) ?? 0),
      mean: luminance.reduce((sum, value) => sum + value, 0) / luminance.length,
    };
  }, png.toString('base64'));
  return { png, ...metrics };
}

async function verifyPostFxToggle(page: Page) {
  await page.keyboard.press('p');
  const postFx = page.getByTestId('btn-toggle-postfx');
  await expect(postFx).toHaveAttribute('aria-pressed', 'true');
  await expect(postFx).toContainText('开启');
  await postFx.click();
  await expect(postFx).toHaveAttribute('aria-pressed', 'false');
  await expect(postFx).toContainText('关闭');
  await expect.poll(() => lighting(page)).toMatchObject({ nativeToneMapping: 'aces' });
  await expect.poll(async () => (await canvasSample(page)).spread, { timeout: 20_000 }).toBeGreaterThan(5);
  await postFx.click();
  await expect(postFx).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => lighting(page)).toMatchObject({ nativeToneMapping: 'disabled' });
  await page.getByRole('button', { name: '继续巡检' }).click();
  await expect.poll(() => snapshot(page)).toMatchObject({ game: { mode: 'PLAYING' } });

}

test('冷库画面正常渲染，后处理可切换，R05 通电后画面增亮', async ({ page }, testInfo) => {
  test.setTimeout(75_000);
  const pageErrors: string[] = [];
  const graphicsErrors: string[] = [];
  const missingAssets: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (fatalWebGl.test(message.text())) graphicsErrors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() === 404 && new URL(response.url()).pathname !== '/favicon.ico') missingAssets.push(response.url());
  });
  await page.addInitScript(() => {
    // Surface a lost context through the same channel as WebGL shader failures.
    document.addEventListener('webglcontextlost', () => console.error('WebGL context lost'), true);
  });

  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => snapshot(page)).toMatchObject({ game: { mode: 'PLAYING' } });
  await expect.poll(async () => (await canvasSample(page)).spread, { timeout: 20_000 }).toBeGreaterThan(5);
  await expect.poll(() => lighting(page)).toMatchObject({
    nativeToneMapping: 'disabled', pointLights: 6, shadowLights: 1, flashlightCookie: true,
  });
  const initial = await canvasSample(page);
  expect(initial.width).toBeGreaterThan(500);
  expect(initial.height).toBeGreaterThan(300);

  await verifyPostFxToggle(page);

  await explore(page, -9.65, -11.62, '密码箱');
  await page.keyboard.press('e');
  await expect(page.getByTestId('safe-keypad-modal')).toBeVisible();
  await page.keyboard.type('0419');
  await page.keyboard.press('Enter');
  await expect.poll(() => snapshot(page)).toMatchObject({
    inventory: { items: expect.arrayContaining([expect.objectContaining({ itemId: 'key_fuse' })]) },
  });

  await explore(page, 10.8, -1.6, '安装保险丝', 2.2);
  await expect.poll(async () => (await canvasSample(page)).spread, { timeout: 20_000 }).toBeGreaterThan(5);
  const before = await canvasSample(page);
  await expect.poll(() => lighting(page)).toMatchObject({ r05Intensity: 5, r02Intensity: 8 });
  await page.keyboard.press('e');
  await expect.poll(() => snapshot(page)).toMatchObject({ game: { flags: { powerRestored: true, r02LightExploded: true } } });
  await expect.poll(() => lighting(page)).toMatchObject({
    pointLights: 6, shadowLights: 1, r05Intensity: 35, r02Intensity: 0,
  });
  await expect.poll(async () => (await canvasSample(page)).mean, { timeout: 20_000 }).toBeGreaterThan(before.mean + 1);
  const after = await canvasSample(page);
  await testInfo.attach('R05 断电', { body: before.png, contentType: 'image/png' });
  await testInfo.attach('R05 通电', { body: after.png, contentType: 'image/png' });

  expect(missingAssets).toEqual([]);
  expect(graphicsErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
