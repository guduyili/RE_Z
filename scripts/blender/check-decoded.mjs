// Exercise the same glTF & Meshopt decoder used by the game. Pixel tests run in Blender.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Box3, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DOORS, LEVEL_BOXES, PROPS } from '../../src/config/level.ts';

globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const dir = process.argv[2] ?? 'public/assets';
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.setKTX2Loader({ load: (_url, onLoad) => onLoad(new Texture()) });
async function scene(name) {
  const file = await readFile(join(dir, name + '.glb'));
  return (await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')).scene;
}

let maxError = 0;
function check(id, actual, expected) {
  const error = Math.max(...expected.map((v, i) => Math.abs(actual[i] - v)));
  if (!(error < 0.00001)) throw new Error(`Rule[DECODE] ${id}=${actual}, expected ${expected} ± 0.00001`);
  maxError = Math.max(error, maxError);
}

function checkBox(root, id, position, size) {
  const mesh = root.children.find(n => n.userData.name === id);
  if (!mesh) throw new Error(`Rule[DECODE] missing mesh ${id}`);
  const box = new Box3().setFromObject(mesh, true);
  check(id, box.getCenter(new Vector3()).toArray(), position);
  check(id, box.getSize(new Vector3()).toArray(), size);
}

const level = await scene('cold-storage-b2');
for (const box of [...LEVEL_BOXES, ...PROPS.filter(p => p.solid)]) {
  checkBox(level, 'COL_' + box.id, box.position, box.size);
}
for (const door of DOORS) {
  const node = level.getObjectByName(door.id);
  check(door.id, node.position.toArray(), door.position);
  check(door.id, new Vector3(1, 0, 0).applyQuaternion(node.quaternion).toArray(),
    door.axis === 'z' ? [0, 0, -1] : [1, 0, 0]);
}
const props = await scene('props-pack');
for (const prop of PROPS) checkBox(props, prop.id, [0, 0, 0], prop.size);
console.log('Decoded GLB max absolute error:', maxError);
