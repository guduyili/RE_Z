import {
  CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace,
} from 'three';
import type { Texture } from 'three';

const SIZE = 128;
type Rgb = [number, number, number];
type MaterialPixel = { color: Rgb; roughness: number; height: number };
type SurfacePattern = (u: number, v: number, grain: number) => MaterialPixel;

export interface PbrTextures {
  baseColor: Texture;
  roughnessMap: Texture;
  bumpMap: Texture;
}

export function textureFromPixels(pixels: Uint8ClampedArray, size = SIZE): Texture {
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (canvas) {
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (context) {
      const image = context.createImageData(size, size);
      image.data.set(pixels);
      context.putImageData(image, 0, 0);
      return new CanvasTexture(canvas);
    }
  }
  return new DataTexture(new Uint8Array(pixels), size, size);
}

function writePixel(target: Uint8ClampedArray, index: number, [r, g, b]: Rgb): void {
  target[index] = r;
  target[index + 1] = g;
  target[index + 2] = b;
  target[index + 3] = 255;
}

function grayscale(value: number): Rgb {
  return [value, value, value];
}

function grainAt(index: number): number {
  const hash = Math.imul(index + 17, 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) & 255) / 255;
}

function tiledTexture(pixels: Uint8ClampedArray, color = false): Texture {
  const texture = textureFromPixels(pixels);
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function createSurface(pattern: SurfacePattern): PbrTextures {
  const colors = new Uint8ClampedArray(SIZE * SIZE * 4);
  const roughness = new Uint8ClampedArray(colors.length);
  const height = new Uint8ClampedArray(colors.length);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const { color, roughness: rough, height: bump } = pattern((i % SIZE) / SIZE, Math.floor(i / SIZE) / SIZE, grainAt(i));
    writePixel(colors, i * 4, color);
    writePixel(roughness, i * 4, grayscale(rough));
    writePixel(height, i * 4, grayscale(bump));
  }
  return { baseColor: tiledTexture(colors, true), roughnessMap: tiledTexture(roughness), bumpMap: tiledTexture(height) };
}

const wave = (phase: number) => Math.sin(phase * Math.PI * 2);
const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

function tilePattern(u: number, v: number, grain: number): MaterialPixel {
  const tileX = (u * 2) % 1;
  const tileY = (v * 2) % 1;
  const seam = Math.min(tileX, 1 - tileX, tileY, 1 - tileY);
  const streak = Math.max(0, wave(u * 7 + 0.12 * wave(v)) - 0.45) * (0.5 + 0.5 * wave(v + u * 2));
  const chips = Math.max(0, wave(u * 5 + v * 3) * wave(v * 4) - 0.45);
  const shade = 181 + 9 * wave(Math.floor(u * 2) * 0.3 + Math.floor(v * 2) * 0.6)
    - 47 * streak - 38 * chips + 13 * (grain - 0.5);
  if (seam < 0.032) return { color: [78 + 15 * grain, 82 + 15 * grain, 77 + 15 * grain], roughness: 222, height: 64 };
  return { color: [shade * 0.91, shade, shade * 1.01], roughness: 141 + 60 * streak + grain * 12, height: seam < 0.06 ? 154 : 186 };
}

function concretePattern(wet: boolean): SurfacePattern {
  return (u, v, grain) => {
    const puddleShape = wave(u + 0.27 * wave(v)) + wave(v * 2 + u) * 0.65 + 0.22 * wave(u * 4 - v * 3);
    const water = wet ? clampUnit((puddleShape - 0.42) * 3.9) : 0;
    const aggregate = (wave(u * 4 + v * 3) * wave(v * 5 - u) + wave(u * 11 + v * 7) * 0.23) * 20;
    const shade = 151 + aggregate + 29 * (grain - 0.5) - 46 * water;
    return {
      color: wet ? [shade * 0.92, shade, shade * 1.03] : [shade * 1.12, shade * 0.94, shade * 0.84],
      roughness: 226 - 181 * water + 7 * grain,
      height: 133 + (1 - water) * (aggregate * 0.5 + grain * 34),
    };
  };
}

function metalPattern(frosted: boolean): SurfacePattern {
  return (u, v, grain) => {
    const streak = wave(v * 53 + 0.06 * wave(u * 3)) * 11 + wave(v * 31) * 10;
    const corrosion = clampUnit((wave(u * 2 + v) * wave(v * 3) + grain * 0.24 - 0.65) * 3);
    const crystal = frosted ? clampUnit((wave(u * 3 - v * 2) + wave(u * 4 + v * 3) * 0.5 + grain * 0.5 - 0.1) * 0.6) : 0;
    const shade = 164 + streak + 20 * (grain - 0.5) - corrosion * 46 + 55 * crystal;
    return {
      color: [shade + corrosion * 42, shade + 13 * crystal, shade - corrosion * 35 + 25 * crystal],
      roughness: 105 + 116 * corrosion + 77 * crystal + grain * 11,
      height: 128 + 24 * corrosion + 33 * crystal + streak * 0.4,
    };
  };
}

export function createProceduralMaterials() {
  const textures = {
    tile: createSurface(tilePattern),
    wetConcrete: createSurface(concretePattern(true)),
    dryConcrete: createSurface(concretePattern(false)),
    steel: createSurface(metalPattern(false)),
    frost: createSurface(metalPattern(true)),
  };
  return {
    ...textures,
    dispose() {
      for (const surface of Object.values(textures)) {
        for (const texture of Object.values(surface)) texture.dispose();
      }
    },
  };
}

export function createFlashlightCookieTexture(): Texture {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = ((i % SIZE) + 0.5) / (SIZE / 2) - 1;
    const y = (Math.floor(i / SIZE) + 0.5) / (SIZE / 2) - 1;
    const radius = Math.hypot(x, y);
    const edge = clampUnit((0.94 - radius) / 0.3);
    const falloff = edge * edge * (3 - 2 * edge);
    const hotspot = 0.74 * Math.exp(-11 * ((x + 0.04) ** 2 + (y - 0.025) ** 2));
    const ring = 0.14 * Math.exp(-((radius - 0.58) ** 2) / 0.003);
    writePixel(pixels, i * 4, grayscale(255 * falloff * (0.25 + hotspot + ring)));
  }
  const texture = textureFromPixels(pixels);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function createDragStainTexture(): Texture {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const u = (i % SIZE) / SIZE;
    const v = Math.floor(i / SIZE) / SIZE;
    const grain = grainAt(i);
    const distance = Math.abs(v - 0.52 - 0.085 * wave(u * 1.5));
    const width = 0.035 + 0.29 * u ** 3 + 0.055 * wave(u * 7 + v * 2) + grain * 0.055;
    const edge = clampUnit((width - distance) * 16) * clampUnit((0.99 - u) * 11) * clampUnit(u * 8);
    const streak = 0.48 + 0.42 * wave(v * 11 + u) ** 2 + grain * 0.1;
    writePixel(pixels, i * 4, [68 + grain * 22, 20 + grain * 5, 17 + grain * 5]);
    pixels[i * 4 + 3] = 218 * edge * streak;
  }
  const texture = textureFromPixels(pixels);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
