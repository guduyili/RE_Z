import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function start(page: Page) {
  const errors: string[] = [];
  page.on('response', (response) => {
    if (response.status() === 404) errors.push(response.url());
  });
  page.on('pageerror', ({ message }) => errors.push(message));
  page.on('console', (message) => {
    if (/webgl.*(error|failed|invalid|lost|unsupported|unavailable)|context lost|gl_invalid|shader error|framebuffer incomplete|冷库 GLB 加载失败/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  await page.addInitScript(() => {
    document.addEventListener('webglcontextlost', () => console.error('WebGL context lost'), true);
  });
  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getLighting()), { timeout: 20_000 }).toMatchObject({
    pointLights: 6, shadowLights: 1, hasEnvironment: true, hasBlenderLevel: true,
  });
  return errors;
}

test('默认 Blender 冷库完整帧满足绘制与三角形预算', async ({ page }) => {
  const errors = await start(page);
  const samples = await page.evaluate(async () => {
    const result = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      do {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      } while (performance.now() - start < 350);
      result.push(window.__RE_Z_E2E__?.getPerfStats());
    }
    return result;
  });
  console.log('R01 v1.5', samples);
  for (const stats of samples) {
    expect(stats?.drawCalls).toBeGreaterThan(0);
    expect(stats?.drawCalls).toBeLessThan(100);
    expect(stats?.triangles).toBeGreaterThan(0);
    expect(stats?.triangles).toBeLessThan(150_000);
  }
  expect(errors).toEqual([]);
});

test('六次有效射击抛壳，空仓后提示装填', async ({ page }) => {
  const errors = await start(page);
  await page.keyboard.press('q');
  await expect(page.locator('.hud-crosshair i').first()).toBeVisible();
  await page.keyboard.press('j');
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getImmersionState().activeShellCasings))
    .toBeGreaterThan(0);
  await expect.poll(async () => {
    await page.keyboard.press('j');
    return page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.toastMessage);
  }, { intervals: [200], timeout: 25_000 }).toBe('弹匣已空，按 R 装填');
  await expect(page.getByRole('status')).toHaveText('弹匣已空，按 R 装填');
  expect(await page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.stats.shotsFired)).toBe(6);
  expect(errors).toEqual([]);
});

test('25 HP 出现暗红脉动，背包冻结，使用绿草药后恢复', async ({ page }) => {
  const errors = await start(page);
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(-11.95, -5.72));
  await expect(page.getByTestId('hud-interaction')).toContainText('绿草药');
  await page.keyboard.press('e');
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(-14.5, -5.7));
  const pulse = page.getByTestId('hud-danger-pulse');
  await page.evaluate(() => window.__RE_Z_E2E__?.triggerTestDamage(75));
  await expect(pulse).toBeVisible();
  expect(await page.evaluate(() => window.__RE_Z_E2E__?.getImmersionState().dangerPulseVisible)).toBe(true);
  const range = await pulse.evaluate(async (node) => {
    const values = [];
    const start = performance.now();
    do {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      values.push(Number(getComputedStyle(node).opacity));
    } while (values.length < 10 || performance.now() - start < 1500);
    return Math.max(...values) - Math.min(...values);
  });
  expect(range).toBeGreaterThan(0.05);
  await page.keyboard.press('Tab');
  await expect(pulse).toBeHidden();
  await page.getByTestId('inv-item-herb_green').click();
  await page.getByTestId('inv-btn-use').click();
  await page.keyboard.press('Tab');
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game))
    .toMatchObject({ mode: 'PLAYING', hp: 65 });
  await expect(pulse).toBeHidden();
  await expect(pulse).toHaveCSS('opacity', '0');
  expect(errors).toEqual([]);
});

test('R02 插销门开始转动时清除附着弹孔', async ({ page }) => {
  const errors = await start(page);
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(-5.95, -2.95, -Math.PI / 2));
  await expect(page.getByTestId('hud-interaction')).toContainText('打开内侧插销门');
  await page.keyboard.press('q');
  await expect(page.locator('.hud-crosshair i').first()).toBeVisible();
  await page.keyboard.press('j');
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getCombatFx().activeDecals)).toBe(1);
  const opening = page.evaluate(async () => {
    const bridge = window.__RE_Z_E2E__;
    const start = performance.now();
    while (bridge && performance.now() - start < 5000) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const { progress } = bridge.getDoors().DOOR_LATCH_R02;
      if (progress > 0.01 && bridge.getCombatFx().activeDecals === 0) return progress;
    }
    return 0;
  });
  await page.keyboard.press('e');
  const progress = await opening;
  expect(progress).toBeGreaterThan(0.01);
  expect(progress).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('推击冷却中按 V 反推抓咬者，提示消失且免除追加伤害', async ({ page }) => {
  const errors = await start(page);
  const prompt = page.getByTestId('hud-grapple-prompt');
  await page.evaluate(() => {
    const bridge = window.__RE_Z_E2E__;
    bridge?.shove();
    bridge?.triggerTestGrapple('zombie_a');
  });
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('按 V / Space 推击挣脱！');
  await page.keyboard.press('v');
  await expect(prompt).toBeHidden();
  expect(await page.evaluate(() => window.__RE_Z_E2E__?.getZombies().zombie_a.state)).toBe('HIT_STAGGER');
  expect(await page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.hp)).toBe(100);
  expect(errors).toEqual([]);
});

test('真实近战命中启动窗口，放弃挣脱再扣 6 HP', async ({ page }) => {
  const errors = await start(page);
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(-6.5, -0.35, 0));
  const prompt = page.getByTestId('hud-grapple-prompt');
  await expect.poll(() => prompt.isVisible(), { intervals: [80], timeout: 15_000 }).toBe(true);
  expect(await page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.hp)).toBe(82);
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.hp), { intervals: [80] }).toBe(76);
  await expect(prompt).toBeHidden();
  expect(errors).toEqual([]);
});

test('行走推进步频，停下后能正常举枪聚焦', async ({ page }) => {
  const errors = await start(page);
  const phase = () => page.evaluate(() => window.__RE_Z_E2E__?.getImmersionState().headBobPhase);
  const idle = await phase();
  await page.keyboard.down('w');
  try {
    await expect.poll(phase, { intervals: [50] }).not.toBe(idle);
  } finally {
    await page.keyboard.up('w');
  }
  await page.keyboard.press('q');
  await expect(page.locator('.hud-crosshair')).toHaveAttribute('data-focused', 'true', { timeout: 12_000 });
  expect(errors).toEqual([]);
});
