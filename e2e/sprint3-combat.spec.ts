import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { ZombieId } from '../src/config/zombies';

async function teleport(page: Page, x: number, z: number, yaw = 0): Promise<void> {
  await page.evaluate(([px, pz, angle]) => window.__RE_Z_E2E__?.teleport(px, pz, angle), [x, z, yaw] as const);
}

async function zombie(page: Page, id: ZombieId) {
  return page.evaluate((key) => window.__RE_Z_E2E__?.getZombies()[key], id);
}

async function fireAtA(page: Page, part: 'legs' | 'head', expectedHp: number): Promise<void> {
  await expect.poll(async () => {
    await page.evaluate((zone) => window.__RE_Z_E2E__?.aimAndShootZombie('zombie_a', zone, true), part);
    return (await zombie(page, 'zombie_a'))?.hp;
  }, { intervals: [40, 80, 120] }).toBe(expectedHp);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.mode)).toBe('PLAYING');
});

test('R02 腿部射击降低阻挡，推击造成硬直，R04 拒绝追击', async ({ page }) => {
  await teleport(page, -6.5, 0.2);
  await fireAtA(page, 'legs', 99);
  const kneeling = await zombie(page, 'zombie_a');
  expect(kneeling).toMatchObject({ state: 'KNEEL', blockingRadius: 0.15 });

  if (!kneeling) throw new Error('R02 缺少丧尸 A');
  const before = await page.evaluate(({ x, z }) => {
    const bridge = window.__RE_Z_E2E__;
    bridge?.teleport(x, z + 1.15, 0);
    bridge?.shove();
    return bridge?.getZombies().zombie_a;
  }, kneeling.position);
  expect(before).toMatchObject({ hp: 94, state: 'HIT_STAGGER' });
  expect(kneeling.position.z - (before?.position.z ?? Infinity)).toBeCloseTo(1.2, 2);

  await teleport(page, -12.2, -5.7);
  await expect.poll(async () => (await zombie(page, 'zombie_a'))?.state).toBe('CHASE');
  await expect.poll(async () => (await zombie(page, 'zombie_a'))?.position.x).toBeLessThan(-7.5);
  await teleport(page, -14.5, -5.7);
  await expect.poll(async () => (await zombie(page, 'zombie_a'))?.state).toBe('IDLE');
  const stopped = await zombie(page, 'zombie_a');
  expect(stopped?.position.x).toBeGreaterThanOrEqual(-13);
  const stillOutside = await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 650));
    return window.__RE_Z_E2E__?.getZombies().zombie_a.position;
  });
  expect(stillOutside).toEqual(stopped?.position);
});

test('R03 密码箱唤醒装死者，R05 通电激活丧尸 B', async ({ page }) => {
  expect(await zombie(page, 'zombie_c')).toMatchObject({ state: 'PLAY_DEAD', awake: false });
  expect(await zombie(page, 'zombie_b')).toMatchObject({ spawned: false, awake: false });

  await teleport(page, -9.65, -11.62);
  await expect.poll(async () => (await zombie(page, 'zombie_c'))?.awake).toBe(true);
  expect((await zombie(page, 'zombie_c'))?.state).not.toBe('PLAY_DEAD');
  await expect(page.getByTestId('hud-interaction')).toContainText('密码箱');
  await page.keyboard.press('e');
  await page.keyboard.type('0419');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('safe-keypad-modal')).toBeHidden();

  await teleport(page, 10.8, -1.6);
  await expect(page.getByTestId('hud-interaction')).toContainText('安装保险丝');
  await page.keyboard.press('e');
  await expect.poll(() => zombie(page, 'zombie_b')).toMatchObject({ hp: 120, spawned: true, awake: true });
});

test('主管以 160 HP 开局，击杀改变 DA 敌人池并在刷新后保留', async ({ page }) => {
  const remaining = () => page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot().game.remainingThreat);
  expect(await remaining()).toMatchObject({ remainingEnemiesTotalHp: 640, remainingEnemiesCount: 5 });
  expect(await zombie(page, 'zombie_e')).toMatchObject({ hp: 160, room: 'R06' });

  await teleport(page, -6.5, 0.2);
  await fireAtA(page, 'head', 75);
  await fireAtA(page, 'head', 30);
  await fireAtA(page, 'head', 0);
  expect(await zombie(page, 'zombie_a')).toMatchObject({ state: 'DEAD', blockingRadius: 0 });
  expect(await remaining()).toMatchObject({ remainingEnemiesTotalHp: 520, remainingEnemiesCount: 4 });

  await page.reload();
  await expect.poll(() => zombie(page, 'zombie_a')).toMatchObject({ hp: 0, state: 'DEAD' });
  expect(await remaining()).toMatchObject({ remainingEnemiesTotalHp: 520, remainingEnemiesCount: 4 });
});
