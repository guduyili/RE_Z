import { describe, expect, it, vi } from 'vitest';
import { DataTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three';
import { createFlashlightCookieTexture, createProceduralMaterials } from '../proceduralMaterials';

function redAt(texture: DataTexture, x: number, y: number): number {
  const { data, width } = texture.image;
  return Number(data?.[(y * width + x) * 4]);
}

describe('离屏冷库贴图', () => {
  it('在无 DOM 时生成同一套可平铺的 PBR 像素，并释放所有纹理', () => {
    const materials = createProceduralMaterials();
    expect(materials.tile.baseColor.colorSpace).toBe(SRGBColorSpace);
    expect(materials.tile.bumpMap.wrapS).toBe(RepeatWrapping);
    expect(materials.tile.roughnessMap.colorSpace).toBe(NoColorSpace);
    const wet = materials.wetConcrete.roughnessMap;
    const dry = materials.dryConcrete.roughnessMap;
    expect(wet).toBeInstanceOf(DataTexture);
    expect(dry).toBeInstanceOf(DataTexture);
    if (!(wet instanceof DataTexture) || !(dry instanceof DataTexture)) throw new Error('缺少离屏像素');
    const { width, height } = wet.image;
    const pixels = Array.from({ length: width * height }, (_, i) => [i % width, Math.floor(i / width)] as const);
    expect(Math.min(...pixels.map(([x, y]) => redAt(wet, x, y)))).toBeLessThanOrEqual(47);
    expect(Math.max(...pixels.map(([x, y]) => redAt(wet, x, y)))).toBeGreaterThanOrEqual(225);
    expect(Math.min(...pixels.map(([x, y]) => redAt(dry, x, y)))).toBeGreaterThanOrEqual(200);
    const dispose = vi.fn();
    wet.addEventListener('dispose', dispose);
    materials.steel.baseColor.addEventListener('dispose', dispose);
    expect(() => materials.dispose()).not.toThrow();
    expect(dispose).toHaveBeenCalledTimes(2);
  });

  it('手电 Cookie 中心为热斑，保留光圈细节并衰减至纯黑', () => {
    const cookie = createFlashlightCookieTexture();
    expect(cookie).toBeInstanceOf(DataTexture);
    if (!(cookie instanceof DataTexture)) throw new Error('缺少离屏像素');
    const center = cookie.image.width / 2;
    expect(redAt(cookie, center, center)).toBeGreaterThan(240);
    expect(redAt(cookie, center, center + Math.floor(center * 0.55))).toBeGreaterThan(25);
    expect(redAt(cookie, 0, center)).toBe(0);
    const dispose = vi.fn();
    cookie.addEventListener('dispose', dispose);
    cookie.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });
});
