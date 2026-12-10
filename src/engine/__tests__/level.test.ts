import { expect, it } from 'vitest';
import { CONNECTIONS, DOORS, LEVEL_BOXES, PROPS, ROOMS, findRoomAt, MIN_PASSAGE_WIDTH, WALL_THICKNESS } from '../../config/level';

it('defines a closed shell except at the eight authored passages', () => {
  expect(CONNECTIONS).toHaveLength(7);
  expect(DOORS).toHaveLength(4);
  const walls = LEVEL_BOXES.filter(({ kind }) => kind === 'wall');
  for (const passage of [...CONNECTIONS, DOORS[0]]) {
    const { position: [x, , z], axis, width } = passage;
    for (const offset of [-width / 2 + 0.04, 0, width / 2 - 0.04]) {
      const px = x + (axis === 'x' ? offset : 0);
      const pz = z + (axis === 'z' ? offset : 0);
      expect(walls.some(({ position: [wx, wy, wz], size: [w, h, d] }) =>
        Math.abs(px - wx) < w / 2 && Math.abs(1 - wy) < h / 2 && Math.abs(pz - wz) < d / 2,
      )).toBe(false);
    }
  }
});

it('keeps the R02 L-shaped path at least 2.2m clear of solid props', () => {
  const { areas } = ROOMS.R02;
  expect(areas).toHaveLength(2);
  for (const { minX, maxX, minZ, maxZ } of areas) {
    expect(Math.min(maxX - minX, maxZ - minZ) - WALL_THICKNESS).toBeGreaterThanOrEqual(MIN_PASSAGE_WIDTH);
  }
  expect(PROPS.filter(({ room, solid }) => room === 'R02' && solid)).toEqual([]);
  const turn = areas[1];
  const drawer = PROPS.find(({ id }) => id === 'DRAWER_DA_R02');
  if (!turn || !drawer) throw new Error('测试缺少 R02 转角或物资抽屉');
  const clearance = turn.maxZ - WALL_THICKNESS / 2 - (drawer.position[2] + drawer.size[2] / 2);
  expect(clearance).toBeGreaterThanOrEqual(MIN_PASSAGE_WIDTH);
  expect(findRoomAt(-6.5, 2)).toBe('R02');
  expect(findRoomAt(-11, -5.7)).toBe('R02');
  expect(findRoomAt(-11, 0)).toBeNull();
});
