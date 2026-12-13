import { BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute } from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../config/level';

const shell = '#304658';
const seam = '#192a36';
const webbing = '#252e32';
const reflector = '#cad7c3';
const clasp = '#9a9177';

function tint(geometry: BufferGeometry, hex: string): BufferGeometry {
  const color = new Color(hex);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
  return geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
}

function panel(color: string, size: Vec3, center: Vec3, tilt = 0): BufferGeometry {
  return tint(new BoxGeometry(...size).rotateZ(tilt).translate(...center), color);
}

function hood(color: string, top: number, base: number, height: number, y: number, z: number) {
  const shape = new CylinderGeometry(top, base, height, 8).rotateY(Math.PI / 8);
  return tint(shape.scale(1.04, 1, 1.1).translate(0, y, z), color);
}

function sideDetails(sign: number) {
  const x = 0.127 * sign;
  return [
    panel(shell, [0.17, 0.15, 0.32], [sign * 0.234, 0.366, 0], -sign * 0.23),
    panel(reflector, [0.132, 0.034, 0.335], [sign * 0.25, 0.367, 0], -sign * 0.23),
    panel(webbing, [0.05, 0.55, 0.05], [x * 1.35, 0.177, 0.184], -sign * 0.14),
    panel('#363937', [0.042, 0.38, 0.036], [x, 0.107, 0.313]),
    panel(clasp, [0.058, 0.056, 0.02], [x, 0.125, 0.338]),
    panel(webbing, [0.032, 0.028, 0.024], [x, 0.125, 0.34]),
    panel(seam, [0.19, 0.63, 0.235], [x, -0.43, 0]),
    panel(webbing, [0.194, 0.19, 0.24], [x, -0.734, 0]),
    panel('#121b20', [0.206, 0.117, 0.35], [x, -0.833, -0.048]),
  ];
}

export function createPlayerWorkwear(): BufferGeometry {
  const parts = [
    panel(shell, [0.49, 0.64, 0.34], [0, 0.14, 0]),
    panel(shell, [0.15, 0.57, 0.2], [-0.302, 0.084, 0], -0.06),
    panel(webbing, [0.14, 0.15, 0.17], [-0.323, -0.236, 0]),
    hood('#374f61', 0.147, 0.182, 0.226, 0.61, 0.015),
    hood(shell, 0.081, 0.147, 0.066, 0.756, 0.015),
    hood(seam, 0.202, 0.18, 0.112, 0.477, 0.015),
    hood('#405766', 0.21, 0.153, 0.137, 0.403, 0.088),
    panel(webbing, [0.508, 0.072, 0.36], [0, -0.118, 0]),
    panel('#625440', [0.366, 0.41, 0.154], [0, 0.112, 0.227]),
    panel('#80694c', [0.379, 0.123, 0.184], [0, 0.272, 0.233]),
    panel('#534535', [0.186, 0.147, 0.058], [0, 0.028, 0.327]),
    panel('#bd883d', [0.133, 0.023, 0.012], [0, 0.072, 0.36]),
    panel(webbing, [0.085, 0.175, 0.086], [-0.256, -0.075, 0.154]),
    panel(seam, [0.014, 0.119, 0.014], [-0.27, 0.065, 0.161]),
    panel(clasp, [0.052, 0.023, 0.01], [-0.256, -0.026, 0.2]),
    panel(clasp, [0.063, 0.093, 0.026], [0.243, -0.119, 0.18]),
    panel(seam, [0.034, 0.062, 0.029], [0.243, -0.119, 0.182]),
    ...sideDetails(-1), ...sideDetails(1),
  ];
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}
