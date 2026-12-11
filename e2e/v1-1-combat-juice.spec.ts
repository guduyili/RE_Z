import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function combatFx(page: Page) {
  return page.evaluate(() => window.__RE_Z_E2E__?.getCombatFx());
}

async function shootWall(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');
  await page.mouse.click(640, 360);
  await expect(page.getByRole('status')).toHaveText('请先按住鼠标右键举枪，再按左键开火');
  expect((await combatFx(page))?.activeDecals).toBe(0);

  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(1.5, 0, Math.PI));
  await page.mouse.down({ button: 'right' });
  try {
    await expect(page.locator('.hud-crosshair i').first()).toBeVisible();
    const sampleShot = page.evaluate(async () => {
      for (let frame = 0; frame < 30; frame++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const fx = window.__RE_Z_E2E__?.getCombatFx();
        if (fx?.activeDecals) return fx;
      }
      return undefined;
    });
    const [shot] = await Promise.all([sampleShot, page.mouse.down()]);
    expect(shot?.activeDecals).toBeGreaterThan(0);
    expect(shot?.recoilPitch).toBeGreaterThan(0);
    expect(shot?.activeParticles).toBeGreaterThan(0);
    expect(shot?.equippedWeapon).toBe('wpn_pistol');
    expect(Math.hypot(shot?.muzzlePosition.x ?? 0, shot?.muzzlePosition.y ?? 0, shot?.muzzlePosition.z ?? 0)).toBeGreaterThan(0.5);
  } finally {
    await page.mouse.up();
    await page.mouse.up({ button: 'right' });
  }
}

async function shootZombie(page: Page): Promise<void> {
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(-6.5, 0.2));
  await expect.poll(async () => (await combatFx(page))?.activeParticles).toBe(0);
  await expect.poll(() => page.evaluate(() => {
    const bridge = window.__RE_Z_E2E__;
    bridge?.aimAndShootZombie('zombie_a', 'torso', true);
    return { hp: bridge?.getZombies().zombie_a.hp, blood: (bridge?.getCombatFx().activeBloodParticles ?? 0) > 0 };
  })).toEqual({ hp: 90, blood: true });
}

async function observeHurtOverlay(page: Page): Promise<void> {
  await page.evaluate(() => window.__RE_Z_E2E__?.teleport(0, 1.3));
  const overlay = page.getByTestId('hud-damage-flash');
  await expect(overlay).toBeAttached();
  const samples = await overlay.evaluate(async (element) => {
    window.__RE_Z_E2E__?.triggerTestDamage(12);
    const opacity: number[] = [];
    const start = performance.now();
    do {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      opacity.push(Number(getComputedStyle(element).opacity));
    } while (performance.now() - start < 1_250);
    return opacity;
  });
  const peak = Math.max(...samples);
  const pulse = samples.slice(samples.indexOf(peak));
  expect(peak).toBeGreaterThan(0.45);
  expect(pulse.some((value) => value > 0.05 && value < peak * 0.8)).toBe(true);
  expect(pulse.every((value, index) => value <= (pulse[index - 1] ?? peak) + 0.001)).toBe(true);
  await expect(overlay).toHaveCSS('opacity', '0');
}

test('枪击命中墙面和丧尸，受击红屏衰减且灯光数量保持稳定', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', ({ message }) => errors.push(message));
  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect(page.getByText('按住右键举枪 · 左键开火 · R 换弹 · 1/2 切枪')).toBeVisible();
  await expect.poll(() => combatFx(page)).toMatchObject({ activeDecals: 0, playerHurtFlash: 0 });
  await shootWall(page);
  await shootZombie(page);
  await observeHurtOverlay(page);
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getLighting())).toMatchObject({
    pointLights: 6, shadowLights: 1,
  });
  expect(errors).toEqual([]);
});
