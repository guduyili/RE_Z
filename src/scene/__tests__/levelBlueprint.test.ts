import { expect, it } from 'vitest';
import { DOORS, EMERGENCY_LIGHTS, LEVEL_BOXES, PASSAGES, PROPS, ROOM_HEIGHT, ROOMS,
  SAMPLE_CLUES, WALL_THICKNESS } from '../../config/level';
import { ZOMBIES, ZOMBIE_IDS } from '../../config/zombies';
import { createZombieRuntime } from '../../engine/zombieCombat';

it('蓝图必须包含全量结构、道具、通道、锚点和运行时出生朝向，数值零漂移', () => {
  const files = import.meta.glob('../../../scripts/blender/blueprint.json', { eager: true, import: 'default' });
  expect(Object.values(files)).toEqual([{
    rooms: ROOMS, roomHeight: ROOM_HEIGHT, wallThickness: WALL_THICKNESS, levelBoxes: LEVEL_BOXES,
    doors: DOORS, passages: PASSAGES, props: PROPS, emergencyLights: EMERGENCY_LIGHTS, sampleClues: SAMPLE_CLUES,
    zombies: Object.fromEntries(ZOMBIE_IDS.map(id => [id, { ...ZOMBIES[id], yaw: createZombieRuntime(id).yaw }])),
  }]);
});
