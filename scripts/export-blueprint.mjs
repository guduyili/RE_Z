import { writeFile } from 'node:fs/promises';
import { DOORS, EMERGENCY_LIGHTS, LEVEL_BOXES, PASSAGES, PROPS, ROOM_HEIGHT, ROOMS,
  SAMPLE_CLUES, WALL_THICKNESS } from '../src/config/level.ts';
import { ZOMBIES } from '../src/config/zombies.ts';

const blueprint = {
  rooms: ROOMS, roomHeight: ROOM_HEIGHT, wallThickness: WALL_THICKNESS, levelBoxes: LEVEL_BOXES,
  passages: PASSAGES, doors: DOORS, props: PROPS, emergencyLights: EMERGENCY_LIGHTS,
  sampleClues: SAMPLE_CLUES, zombies: ZOMBIES,
};

function serialize(key, value) {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new RangeError(`Rule[FINITE] ${key}=${value}, expected finite number`);
  }
  return value;
}

await writeFile(new URL('./blender/blueprint.json', import.meta.url), JSON.stringify(blueprint, serialize, 2) + '\n');
console.log(`Blueprint: ${LEVEL_BOXES.length} boxes, ${DOORS.length} doors, ${PROPS.length} props`);
