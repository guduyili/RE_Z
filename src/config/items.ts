export type ItemCategory = 'weapon' | 'ammo' | 'consumable' | 'key';

interface ItemBase {
  name: string;
  width: number;
  height: number;
  maxStack: number;
}

export type ItemDefinition = ItemBase & (
  | { category: 'weapon' | 'ammo' | 'key' }
  | { category: 'consumable'; heal?: number; damageReduction?: { durationSec: number; fraction: number } }
);

const singleCell = { width: 1, height: 1, maxStack: 1 };

export const ITEMS = {
  wpn_pistol: { ...singleCell, name: '9mm 巡检手枪', category: 'weapon', width: 2 },
  wpn_shotgun: { ...singleCell, name: '短管防暴霰弹枪', category: 'weapon', width: 3 },
  ammo_9mm: { ...singleCell, name: '9mm 手枪弹', category: 'ammo', maxStack: 15 },
  ammo_shell: { ...singleCell, name: '12 号霰弹', category: 'ammo', maxStack: 6 },
  herb_green: { ...singleCell, name: '绿草药', category: 'consumable', heal: 40 },
  herb_red: { ...singleCell, name: '红草药', category: 'consumable' },
  herb_gg: { ...singleCell, name: '混合草药（双绿）', category: 'consumable', heal: 80 },
  herb_gr: {
    ...singleCell, name: '混合草药（红绿）', category: 'consumable', heal: 100,
    damageReduction: { durationSec: 15, fraction: 0.2 },
  },
  key_fuse: { ...singleCell, name: '备用主保险丝', category: 'key' },
  key_card_red: { ...singleCell, name: '主管红色离场卡', category: 'key' },
} as const satisfies Record<string, ItemDefinition>;

export type ItemId = keyof typeof ITEMS;

export interface CraftingRecipe {
  ingredients: readonly [ItemId, ItemId];
  result: ItemId;
}

export const CRAFTING_RECIPES: readonly CraftingRecipe[] = [
  { ingredients: ['herb_green', 'herb_green'], result: 'herb_gg' },
  { ingredients: ['herb_green', 'herb_red'], result: 'herb_gr' },
];

export function isItemId(value: unknown): value is ItemId {
  return typeof value === 'string' && Object.hasOwn(ITEMS, value);
}
