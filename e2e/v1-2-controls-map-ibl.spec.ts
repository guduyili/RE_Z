import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function start(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.mode)).toBe('PLAYING');
}

async function shotState(page: Page) {
  return page.evaluate(() => {
    const game = window.__RE_Z_E2E__;
    return {
      decals: game?.getCombatFx().activeDecals,
      loaded: game?.getSnapshot().inventory.items.find(({ itemId }) => itemId === 'wpn_pistol')?.loadedAmmo,
    };
  });
}

async function faceReceptionWall(page: Page): Promise<void> {
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(1.5, 0, Math.PI));
}

test('低开销环境光保留单一阴影源且默认启动无错误或缺失资源', async ({ page }) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('response', (response) => { if (response.status() === 404) failures.push(response.url()); });
  page.on('console', (message) => {
    if (/GL_INVALID|WebGL.*(?:error|failed|lost)|framebuffer incomplete/i.test(message.text())) failures.push(message.text());
  });
  await start(page);
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getLighting())).toMatchObject({
    pointLights: 6, shadowLights: 1, flashlightCookie: true, hasEnvironment: true,
  });
  expect(failures).toEqual([]);
});

test('M 打开 B2 地图，Esc 保持打开，拾取暗房草药后变蓝', async ({ page }) => {
  await start(page);
  await page.keyboard.press('m');
  const map = page.getByTestId('map-modal');
  const safeRoom = page.getByTestId('map-room-R04');
  await expect(map).toBeVisible();
  await expect(safeRoom).toHaveAttribute('data-status', 'incomplete');
  await safeRoom.click();
  await expect(map.getByText('绿草药', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(map).toBeVisible();
  await page.keyboard.press('m');
  await expect(map).toBeHidden();
  await page.evaluate(() => {
    window.__RE_Z_E2E__?.teleport(-16.9, -7.35);
    window.__RE_Z_E2E__?.interact();
  });
  await page.keyboard.press('m');
  await expect(safeRoom).toHaveAttribute('data-status', 'cleared');
  await page.keyboard.press('Tab');
  await expect(map).toBeHidden();
});

test('默认鼠标模式可使用 Q / J 举枪开火', async ({ page }) => {
  await start(page);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');
  await faceReceptionWall(page);
  await page.keyboard.press('q');
  const crosshair = page.locator('.hud-crosshair i').first();
  await expect(crosshair).toBeVisible();
  await expect.poll(() => shotState(page)).toEqual({ decals: 0, loaded: 6 });
  await page.keyboard.press('j');
  await expect.poll(() => shotState(page)).toEqual({ decals: 1, loaded: 5 });
  await page.keyboard.press('q');
  await expect(crosshair).toBeHidden();
});

test('菜单切换触屏后无需锁定即可举枪并开火', async ({ page }) => {
  await start(page);
  await page.keyboard.press('p');
  const controls = page.getByTestId('btn-cycle-control');
  for (const label of ['鼠标', '触控板', '触屏']) {
    await controls.click();
    await expect(controls.locator('span')).toHaveText(label);
  }
  await page.getByRole('button', { name: '继续巡检' }).click();
  await expect(page.getByTestId('touch-joystick')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await faceReceptionWall(page);
  const aim = page.getByTestId('touch-btn-aim');
  await aim.click();
  await expect(aim).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.hud-crosshair i').first()).toBeVisible();
  await page.getByTestId('touch-btn-fire').click();
  await expect.poll(() => shotState(page)).toEqual({ decals: 1, loaded: 5 });
});

test('触控板拖动只转向，举枪后的短按才开火', async ({ page }) => {
  await start(page);
  await page.keyboard.press('p');
  const controls = page.getByTestId('btn-cycle-control');
  await controls.click();
  await controls.click();
  await expect(controls.locator('span')).toHaveText('触控板');
  await page.getByRole('button', { name: '继续巡检' }).click();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await faceReceptionWall(page);
  await page.keyboard.press('q');
  await expect(page.locator('.hud-crosshair i').first()).toBeVisible();

  const yaw = () => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().runtime.yaw ?? 0);
  const before = await yaw();
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(688, 360, { steps: 6 });
  await page.mouse.up();
  await expect.poll(yaw).toBeLessThan(before - 0.05);
  expect(await shotState(page)).toEqual({ decals: 0, loaded: 6 });
  await faceReceptionWall(page);
  await page.mouse.click(640, 360);
  await expect.poll(() => shotState(page)).toEqual({ decals: 1, loaded: 5 });
});

test.describe('原生触点', () => {
  test.use({ hasTouch: true });

  test('摇杆被第一指占用时，其他手指可以举枪和开火', async ({ page }) => {
    await start(page);
    const joystick = page.getByTestId('touch-joystick');
    const aim = page.getByTestId('touch-btn-aim');
    const fire = page.getByTestId('touch-btn-fire');
    await expect(joystick).toBeVisible();
    await faceReceptionWall(page);
    const [joystickBox, aimBox, fireBox] = await Promise.all([
      joystick.boundingBox(), aim.boundingBox(), fire.boundingBox(),
    ]);
    if (!joystickBox || !aimBox || !fireBox) throw new Error('触屏按钮没有可用的点击区域');
    const point = (box: typeof joystickBox, id: number) => ({
      x: box.x + box.width / 2, y: box.y + box.height / 2, id,
    });
    const thumb = point(joystickBox, 1);
    const client = await page.context().newCDPSession(page);
    const moved = { ...thumb, x: thumb.x + 10 };
    const aimPoint = point(aimBox, 2);
    const cap = joystick.locator('.touch-joystick-thumb');
    try {
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [thumb] });
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [moved] });
      await expect(cap).not.toHaveCSS('transform', 'none');
      await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [moved, aimPoint] });
      await expect(aim).toHaveAttribute('aria-pressed', 'true');
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [moved, aimPoint, point(fireBox, 3)],
      });
      await expect.poll(() => shotState(page)).toEqual({ decals: 1, loaded: 5 });
    } finally {
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await client.detach();
    }
    await expect(cap).toHaveCSS('transform', 'none');
    await expect(aim).toHaveAttribute('aria-pressed', 'true');
  });
});
