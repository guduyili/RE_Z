import type { HealthStatus } from '../config/combat';
import { isWeaponId } from './inventory';
import { isFiniteBetween, isRecord } from './primitives';

export interface HeadBobInput {
  horizontalSpeed: number;
  isSprinting: boolean;
  isAiming: boolean;
  healthStatus: HealthStatus;
  delta: number;
}

export function assertDelta(value: unknown): asserts value is number {
  if (!isFiniteBetween(value, 0, Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`Rule[FRAME_DELTA] 实际为 ${value}，秒数应在 0 到 ${Number.MAX_SAFE_INTEGER} 之间`);
  }
}

export function assertHeadBobInput(value: unknown): asserts value is HeadBobInput {
  if (!isRecord(value)) throw new TypeError(`Rule[BOB_INPUT] 实际为 ${value}，预期步频参数对象`);
  assertDelta(value.delta);
  const { horizontalSpeed, isSprinting, isAiming, healthStatus } = value;
  if (!isFiniteBetween(horizontalSpeed, 0, Number.MAX_VALUE)) {
    throw new RangeError(`Rule[BOB_SPEED] 实际为 ${horizontalSpeed}，预期非负有限速度`);
  }
  if (typeof isSprinting !== 'boolean' || typeof isAiming !== 'boolean') {
    throw new TypeError(`Rule[BOB_MODE] 疾跑和瞄准实际为 ${isSprinting}, ${isAiming}，预期布尔值`);
  }
  if (healthStatus !== 'FINE' && healthStatus !== 'CAUTION' && healthStatus !== 'DANGER') {
    throw new RangeError(`Rule[BOB_HEALTH] 实际为 ${healthStatus}，预期 FINE、CAUTION 或 DANGER`);
  }
}

export function assertEjection(muzzle: unknown, yaw: unknown, weaponId: unknown): void {
  if (!isRecord(muzzle)) throw new TypeError(`Rule[EJECTION] 实际为 ${muzzle}，预期三维坐标`);
  const { x, y, z } = muzzle;
  if (![x, y, z, yaw].every(Number.isFinite)) {
    throw new RangeError(`Rule[EJECTION_POSE] 实际为 (${x}, ${y}, ${z}), ${yaw}，预期有限坐标和朝向`);
  }
  if (!isWeaponId(weaponId)) {
    throw new RangeError(`Rule[EJECTION_TYPE] 实际为 ${weaponId}，预期 wpn_pistol 或 wpn_shotgun`);
  }
}

export function assertAttackerId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.length) {
    throw new TypeError(`Rule[ATTACKER_ID] 实际为 ${value}，预期非空丧尸 ID`);
  }
}
