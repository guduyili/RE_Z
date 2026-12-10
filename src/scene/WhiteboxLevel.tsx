import { RigidBody } from '@react-three/rapier';
import { DOORS, getDoorPanel, LEVEL_BOXES, PROPS, SHOT_SURFACES_NAME, TARGETS } from '../config/level';
import type { HitZone } from '../config/combat';
import type { Vec3 } from '../config/level';
import { useGameStore } from '../store/useGameStore';
import { isDoorOpen } from './whiteboxInteractions';

interface BoxProps {
  name: string;
  position: Vec3;
  size: Vec3;
  color: string;
  castShadow?: boolean;
}

function Box({ name, position, size, color, castShadow = true }: BoxProps) {
  return (
    <mesh name={name} position={position} castShadow={castShadow} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.88} />
    </mesh>
  );
}

const targetZones: readonly { hitZone: HitZone; position: Vec3; size: Vec3; color: string }[] = [
  { hitZone: 'legs', position: [0, 0.35, 0], size: [0.37, 0.7, 0.28], color: '#a08c6b' },
  { hitZone: 'torso', position: [0, 1.035, 0], size: [0.59, 0.67, 0.31], color: '#c1a774' },
  { hitZone: 'head', position: [0, 1.55, 0], size: [0.33, 0.36, 0.31], color: '#e2c194' },
];

function WhiteboxDoors() {
  const flags = useGameStore((state) => state.flags);
  return DOORS.map((door) => {
    if (isDoorOpen(door.id, flags)) return null;
    return (
      <RigidBody key={door.id} type="fixed" colliders="cuboid" name={door.id}>
        <Box name={door.label} {...getDoorPanel(door)} />
      </RigidBody>
    );
  });
}

export function WhiteboxLevel() {
  return (
    <group name={SHOT_SURFACES_NAME}>
      <RigidBody type="fixed" colliders="cuboid" name="B2 结构">
        {LEVEL_BOXES.map((box) => (
          <Box key={box.id} name={box.id} position={box.position}
            size={box.size} color={box.color} castShadow={box.kind !== 'floor'} />
        ))}
        {PROPS.filter(({ solid }) => solid).map((prop) => <Box key={prop.id} name={prop.id} {...prop} />)}
      </RigidBody>
      <WhiteboxDoors />
      {PROPS.filter(({ solid }) => !solid).map((prop) => <Box key={prop.id} name={prop.id} {...prop} />)}
      {TARGETS.map(({ room, position }) => (
        <group key={room} name={`白盒标靶 ${room}`} position={position}>
          {targetZones.map(({ hitZone, position, size, color }) => (
            <mesh key={hitZone} position={position} castShadow receiveShadow userData={{ isShootableTarget: true, hitZone }}>
              <boxGeometry args={size} />
              <meshStandardMaterial color={color} emissive="#513415" emissiveIntensity={0.22} roughness={0.8} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
