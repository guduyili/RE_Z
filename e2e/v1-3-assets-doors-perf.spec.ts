import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function start(page: Page) {
  const errors: string[] = [];
  page.on('response', (response) => { if (response.status() === 404) errors.push(response.url()); });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/webgl[^\n]*(error|failed|invalid|lost|unsupported|unavailable)|context lost|gl_invalid|shader error|framebuffer incomplete/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getLighting()), { timeout: 20_000 }).toMatchObject({
    pointLights: 6, shadowLights: 1, hasEnvironment: true, hasBlenderLevel: true,
  });
  return errors;
}

test('默认资产无错误，暂停按钮及 F3 切换完整帧预算', async ({ page }) => {
  const errors = await start(page);
  const overlay = page.getByTestId('perf-overlay');
  await expect(overlay).toHaveCount(0);
  await page.keyboard.press('p');
  const toggle = page.getByTestId('btn-toggle-perf');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(overlay).toBeVisible();
  await expect(overlay).toContainText(/Tris\s+[1-9]/);
  const stats = await page.evaluate(() => window.__RE_Z_E2E__?.getPerfStats());
  console.log('R01 WebGL', stats);
  expect(stats?.drawCalls).toBeGreaterThan(0);
  expect(stats?.drawCalls).toBeLessThan(100);
  expect(stats?.triangles).toBeGreaterThan(0);
  expect(stats?.triangles).toBeLessThan(150_000);
  await page.keyboard.press('F3');
  await expect(overlay).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: '继续巡检' }).click();
  await page.keyboard.press('F3');
  await expect(overlay).toBeVisible();
  expect(errors).toEqual([]);
});

for (const zone of ['head', 'legs', 'torso'] as const) {
  test(`R02 命中 ${zone} 时准星反馈可见并淡出`, async ({ page }) => {
    const errors = await start(page);
    const marker = page.getByTestId('hud-hit-marker');
    await expect(marker).toBeHidden();
    const seen = await marker.evaluate(async (node, part) => {
      const bridge = window.__RE_Z_E2E__;
      bridge?.teleport(-6.5, 0.2, 0);
      const start = performance.now();
      let shotFrame = -1;
      let frame = 0;
      do {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        frame++;
        if (bridge?.getZombies().zombie_a.hp === 120) {
          bridge.aimAndShootZombie('zombie_a', part, true);
          shotFrame = frame;
        }
        const style = getComputedStyle(node);
        if (node.getBoundingClientRect().width && style.visibility === 'visible' && Number(style.opacity) > 0) {
          return node.getAttribute('data-zone');
        }
      } while (performance.now() - start < 5000 || (shotFrame >= 0 && frame - shotFrame < 3));
      return null;
    }, zone);
    expect(seen).toBe(zone);
    await expect(marker).toBeHidden({ timeout: 1500 });
    expect(errors).toEqual([]);
  });
}

test('R02 内侧解锁后门板渐开，玩家可以步行进入接待厅', async ({ page }) => {
  const errors = await start(page);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(-5.85, -1.83, -Math.PI / 2));
  await expect(page.getByTestId('hud-interaction')).toContainText('打开内侧插销门');
  const door = () => page.evaluate(() => window.__RE_Z_E2E__?.getDoors().DOOR_LATCH_R02);
  expect(await door()).toMatchObject({ isOpen: false, progress: 0 });
  const moving = page.evaluate(async () => {
    const start = performance.now();
    while (performance.now() - start < 5000) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const latch = window.__RE_Z_E2E__?.getDoors().DOOR_LATCH_R02;
      if (latch?.isOpen && latch.progress > 0) return latch.progress;
    }
    return 0;
  });
  await page.keyboard.press('e');
  const progress = await moving;
  expect(progress).toBeGreaterThan(0);
  expect(progress).toBeLessThan(1);
  await page.keyboard.down('w');
  try {
    await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().runtime.playerPosition.x))
      .toBeGreaterThan(-4.6);
  } finally {
    await page.keyboard.up('w');
  }
  await expect.poll(door).toMatchObject({ isOpen: true, progress: 1 });
  expect(errors).toEqual([]);
});
