import type { RootState } from '@react-three/fiber';
import type { RapierRigidBody, useRapier } from '@react-three/rapier';
import { MathUtils, Vector3 } from 'three';
import { GRAPPLE_SECONDS } from '../engine/immersion';
import { runtimeState } from '../engine/runtimeState';

type PhysicsContext = Pick<ReturnType<typeof useRapier>, 'world' | 'rapier'>;
interface CameraRig {
  forward: Vector3;
  right: Vector3;
  shoulder: Vector3;
  arm: Vector3;
  lookAt: Vector3;
  aimBlend: number;
  armLength: number;
}

export function createCameraRig(): CameraRig {
  return {
    forward: new Vector3(), right: new Vector3(), shoulder: new Vector3(),
    arm: new Vector3(), lookAt: new Vector3(), aimBlend: 0, armLength: 0,
  };
}

function setCameraLook(rig: CameraRig, camera: RootState['camera'], yaw: number, pitch: number, nowMs: number): void {
  const { recoilPitch, screenShakeIntensity } = runtimeState;
  const shake = screenShakeIntensity * 0.006;
  const lookYaw = yaw + Math.sin(nowMs * 0.056) * shake;
  const lookPitch = pitch + recoilPitch + Math.sin(nowMs * 0.071) * shake;
  rig.lookAt.set(-Math.sin(lookYaw) * Math.cos(lookPitch), Math.sin(lookPitch), -Math.cos(lookYaw) * Math.cos(lookPitch));
  camera.lookAt(rig.lookAt.add(camera.position));
  const { headBob, grapple } = runtimeState;
  const elapsed = GRAPPLE_SECONDS - grapple.remaining;
  const tremor = grapple.active ? 0.033 * Math.sin(elapsed * 44) * Math.exp(-elapsed * 4) : 0;
  camera.rotateZ(headBob.roll + tremor);
}

export function updateShoulderCamera(
  rig: CameraRig,
  camera: RootState['camera'],
  player: RapierRigidBody,
  { world, rapier }: PhysicsContext,
  delta: number,
  titleYaw = 0,
): number {
  const { playerPosition: { x, y, z }, pitch, isAiming } = runtimeState;
  const yaw = runtimeState.yaw + titleYaw;
  const { forward, right, shoulder, arm } = rig;
  forward.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  rig.aimBlend = MathUtils.damp(rig.aimBlend, Number(isAiming), 12, delta);
  const aim = rig.aimBlend;
  const { headBob, grapple } = runtimeState;
  shoulder.set(x, y + 0.52 + headBob.offsetY, z).addScaledVector(right, 0.14 + headBob.offsetX);
  arm.copy(forward).multiplyScalar(-MathUtils.lerp(2.2, 1.25, aim))
    .addScaledVector(right, MathUtils.lerp(0.52, 0.31, aim));
  arm.y += MathUtils.lerp(0.22, 0.06, aim);
  const desiredLength = arm.length();
  arm.divideScalar(desiredLength);

  const ray = new rapier.Ray(shoulder, arm);
  const wall = world.castRay(ray, desiredLength, true, rapier.QueryFilterFlags.ONLY_FIXED, undefined, undefined, player);
  const limit = wall ? Math.max(0, wall.timeOfImpact - 0.15) : desiredLength;
  rig.armLength = Math.min(limit, MathUtils.damp(rig.armLength, limit, 14, delta));
  camera.position.copy(shoulder).addScaledVector(arm, rig.armLength);
  setCameraLook(rig, camera, yaw, pitch, performance.now());
  if ('fov' in camera) {
    const fov = MathUtils.lerp(61, 48, aim) - 3 * grapple.remaining / GRAPPLE_SECONDS;
    if (Math.abs(fov - camera.fov) > 0.015) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
  camera.updateMatrixWorld();
  return rig.armLength;
}
