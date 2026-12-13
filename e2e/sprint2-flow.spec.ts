import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

async function snapshot(page: Page) {
  return page.evaluate(() => window.__RE_Z_E2E__?.getSnapshot());
}

async function explore(page: Page, x: number, z: number, prompt: string): Promise<void> {
  await page.evaluate(([nextX, nextZ]) => window.__RE_Z_E2E__?.teleport(nextX, nextZ), [x, z] as const);
  await expect(page.getByTestId('hud-interaction')).toContainText(prompt);
  await page.keyboard.press('e');
}

async function center(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error(`拖拽目标不可见：${locator}`);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function dragTo(page: Page, source: Locator, target: Locator): Promise<void> {
  const start = await center(source);
  const end = await center(target);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

test('从夜班交接、背包和密码箱，经刷新续档后撤离', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: '开始巡检' }).click();
  await expect.poll(() => snapshot(page)).toMatchObject({ game: { mode: 'PLAYING' } });

  await explore(page, -4.25, -1.68, '夜班交接单');
  await expect(page.getByTestId('document-title')).toHaveText('夜班交接单');
  await expect(page.getByTestId('document-clue')).toContainText('配电与红卡');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('document-modal')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('document-modal')).toBeHidden();

  await explore(page, -2.45, -1.68, '接待台弹药');
  await explore(page, -11.95, -5.72, '绿草药');
  await expect.poll(() => snapshot(page)).toMatchObject({ game: { flags: { r02WalkieTriggered: true } } });
  await explore(page, 10.9, 2.1, '配电台物资');
  await page.keyboard.press('Tab');
  const inventory = page.getByTestId('inventory-modal');
  await expect(inventory).toBeVisible();
  await expect(page.getByTestId('inv-grid').locator('[data-testid^="inv-cell-"]')).toHaveCount(24);

  const pistol = await page.getByTestId('inv-item-wpn_pistol').boundingBox();
  if (!pistol) throw new Error('背包中缺少初始手枪');
  const landing = page.getByTestId('inv-cell-1-5');
  const end = await center(landing);
  await page.mouse.move(pistol.x + 12, pistol.y + pistol.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await expect(landing).toHaveAttribute('data-drop', 'invalid');
  await page.keyboard.press('r');
  await expect(landing).toHaveAttribute('data-drop', 'valid');
  await page.mouse.up();
  await expect.poll(async () => (await snapshot(page))?.inventory.items.find(({ itemId }) => itemId === 'wpn_pistol'))
    .toMatchObject({ row: 1, col: 5, rotated: true });

  await dragTo(page, page.getByTestId('inv-item-herb_red'), page.getByTestId('inv-item-herb_green'));
  await expect(page.getByTestId('inv-item-herb_gr')).toBeVisible();
  await page.keyboard.press('i');
  await expect(inventory).toBeHidden();

  await explore(page, -17.8, -4.1, '储物铁箱');
  const storage = page.getByTestId('inv-storage-panel');
  await expect(storage).toBeVisible();
  await page.getByTestId('inv-item-herb_gr').click();
  await page.getByTestId('inv-btn-store').click();
  await expect(page.getByTestId('inv-item-herb_gr')).toBeHidden();
  await storage.getByTestId('inv-btn-take-herb_gr').click();
  await expect(page.getByTestId('inv-item-herb_gr')).toBeVisible();
  await page.getByTestId('inv-close').click();

  await explore(page, -9.65, -11.62, '密码箱');
  for (let digit = 0; digit < 4; digit++) await page.getByTestId('keypad-digit-1').click();
  await page.getByTestId('keypad-submit').click();
  await expect(page.getByTestId('keypad-error')).toBeVisible();
  await page.getByTestId('keypad-clear').click();
  await page.keyboard.type('0419');
  await expect(page.getByTestId('keypad-display')).toHaveText('0419');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('safe-keypad-modal')).toBeHidden();
  await expect.poll(() => snapshot(page)).toMatchObject({ inventory: { items: expect.arrayContaining([
    expect.objectContaining({ itemId: 'key_fuse' }),
    expect.objectContaining({ itemId: 'ammo_9mm', quantity: 14 }),
  ]) } });

  await explore(page, 10.8, -1.6, '安装保险丝');
  await expect.poll(() => snapshot(page)).toMatchObject({ game: { flags: { powerRestored: true } } });
  expect((await snapshot(page))?.inventory.items.some(({ itemId }) => itemId === 'key_fuse')).toBe(false);

  await explore(page, 3.65, -2.45, '应急枪柜');
  await expect.poll(() => snapshot(page)).toMatchObject({ inventory: { items: expect.arrayContaining([
    expect.objectContaining({ itemId: 'wpn_shotgun' }),
    expect.objectContaining({ itemId: 'ammo_shell', quantity: 3 }),
  ]) } });

  await explore(page, -17.9, -7.37, '检疫记录本');
  await expect(page.getByRole('status')).toContainText('已在 R04 检疫记录本存档');
  await page.reload();
  await expect.poll(() => snapshot(page)).toMatchObject({
    game: { mode: 'PAUSED', flags: { powerRestored: true, r02WalkieTriggered: true }, stats: { savesCount: 1 } },
    inventory: { items: expect.arrayContaining([expect.objectContaining({ itemId: 'wpn_shotgun' })]) },
  });
  await page.getByRole('button', { name: '继续巡检' }).click();

  await explore(page, 4.7, -7.8, '主管红色离场卡');
  await explore(page, 2.7, 3.15, '撤离卷帘门');
  await expect(page.getByTestId('clear-modal')).toBeVisible();
  await expect(page.getByTestId('clear-rank')).toHaveText(/^[SABC]$/);
  await expect(page.getByTestId('clear-restart')).toBeVisible();
  expect((await snapshot(page))?.game.mode).toBe('CLEAR');
});
