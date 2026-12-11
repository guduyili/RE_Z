import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh, MeshStandardMaterial, Texture, TextureLoader } from 'three';
import { loadBlenderLevel } from '../blenderLevelAssets';

function fixture(collider: boolean): string {
  const vertices = new Float32Array([
    0, 0, 0, 1, 0, 1, 0, 1, 0,
    0, 0, 1, 0, 0, 1,
  ]);
  const extras = { lightMap: { url: 'https://example.test/baked.png', intensity: 0.7 } };
  const definition = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1], extras }],
    nodes: [{ name: collider ? 'COL_Wall_01' : 'Wall', mesh: 0 }, { name: 'NAV_WALKABLE', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_1: 1 } }] }],
    buffers: [{ byteLength: vertices.byteLength }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
    ],
  };
  const json = new TextEncoder().encode(JSON.stringify(definition));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binaryOffset = 20 + jsonLength;
  const bytes = new Uint8Array(binaryOffset + 8 + vertices.byteLength);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, 0x46546c67, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, bytes.length, true);
  header.setUint32(12, jsonLength, true);
  header.setUint32(16, 0x4e4f534a, true);
  bytes.fill(32, 20, binaryOffset);
  bytes.set(json, 20);
  header.setUint32(binaryOffset, vertices.byteLength, true);
  header.setUint32(binaryOffset + 4, 0x004e4942, true);
  bytes.set(new Uint8Array(vertices.buffer), binaryOffset + 8);
  return `data:model/gltf-binary;base64,${btoa(String.fromCharCode(...bytes))}`;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GLB 资产加载', () => {
  it('从二进制 GLB 读取碰撞体和光照图引用，释放加载成功的资源', async () => {
    vi.stubGlobal('ProgressEvent', class extends Event {});
    vi.stubGlobal('document', { baseURI: 'https://example.test/' });
    const texture = new Texture<HTMLImageElement>();
    const loadTexture = vi.spyOn(TextureLoader.prototype, 'loadAsync').mockResolvedValue(texture);
    const level = await loadBlenderLevel({ glbUrl: fixture(true) });
    const disposed = vi.fn();
    texture.addEventListener('dispose', disposed);
    try {
      expect(level.root.getObjectByName('COL_Wall_01')?.visible).toBe(false);
      expect(level.parsed.colliders).toHaveLength(1);
      const walkable = level.parsed.walkableMeshes[0];
      expect(walkable).toBeInstanceOf(Mesh);
      if (!walkable) throw new Error('GLB 缺少预期的导航网格');
      expect(walkable.material).toBeInstanceOf(MeshStandardMaterial);
      expect(walkable.material).toMatchObject({ lightMap: texture, lightMapIntensity: 0.7 });
      expect(loadTexture).toHaveBeenCalledWith('https://example.test/baked.png');
      expect(texture.channel).toBe(1);
      walkable.geometry.addEventListener('dispose', disposed);
    } finally {
      level.dispose();
    }
    expect(disposed).toHaveBeenCalledTimes(2);
  });

  it('缺少 COL 网格时拒绝接管游戏世界', async () => {
    vi.stubGlobal('ProgressEvent', class extends Event {});
    await expect(loadBlenderLevel({ glbUrl: fixture(false) })).rejects.toThrow('Rule[GLB_STATIC_COLLIDERS]');
  });
});
