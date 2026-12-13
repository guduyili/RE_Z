import { expect, it } from 'vitest';
import { getDoorTransform, stepDoorOpenProgress } from '../doorAnimation';
import { resetRuntimeState, runtimeState } from '../runtimeState';

it('按秒双向推进，丢帧和反向时仍限制在 0 到 1', () => {
  expect(stepDoorOpenProgress(0, true, 0.275)).toBeCloseTo(0.5);
  expect(stepDoorOpenProgress(0.7, false, 0.11)).toBeCloseTo(0.5);
  expect(stepDoorOpenProgress(0.5, true, -1)).toBe(0.5);
  expect(stepDoorOpenProgress(0.3, false, 1)).toBe(0);
  expect(stepDoorOpenProgress(0.7, true, 1)).toBe(1);
  let progress = 0;
  for (let i = 0; i < 33; i++) progress = stepDoorOpenProgress(progress, true, 1 / 60);
  expect(progress).toBe(1);
});

it.each(['DOOR_LATCH_R02', 'DOOR_SHORTCUT_R06'] as const)('%s 绕侧边单调缓出到 98 度', (id) => {
  expect(getDoorTransform(id, -1)).toEqual({ rotationY: 0, offsetX: 0, offsetY: 0 });
  const angles = Array.from({ length: 11 }, (_, i) => getDoorTransform(id, i / 10).rotationY);
  expect(angles[5]).toBeCloseTo(1.49662, 4);
  expect(angles[10]).toBeCloseTo(1.71042, 4);
  expect(angles.every((a, i) => a > (angles[i - 1] ?? -1))).toBe(true);
});

it('电控门沿局部宽度滑移，卷帘门只上升', () => {
  expect(getDoorTransform('DOOR_POWER_R06', 1)).toEqual({ rotationY: 0, offsetX: 2.05, offsetY: 0 });
  expect(getDoorTransform('DOOR_EXIT_R01', 0.5)).toEqual({ rotationY: 0, offsetX: 0, offsetY: 1.75 });
  expect(getDoorTransform('DOOR_EXIT_R01', 2).offsetY).toBe(2);
});

it('新局清除门进度、命中标记和采样值', () => {
  runtimeState.lastHitMarker = { atMs: 1, hitZone: 'head', x: 0, y: 0, z: 0 };
  runtimeState.doorProgress.DOOR_LATCH_R02 = 0.5;
  runtimeState.perfStats.drawCalls = 55;
  resetRuntimeState();
  expect(runtimeState.lastHitMarker).toBeNull();
  expect(runtimeState.doorProgress.DOOR_LATCH_R02).toBe(0);
  expect(runtimeState.perfStats).toEqual({ drawCalls: 0, triangles: 0, fps: 0, geometries: 0, textures: 0 });
});
