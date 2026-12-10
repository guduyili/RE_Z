import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { MeshBasicMaterial, MeshStandardMaterial } from 'three';
import { RigidBody } from '@react-three/rapier';
import { DOORS, getDoorPanel, LEVEL_BOXES, PROPS, SAFE_CONTENTS_R03, SAMPLE_CLUES, SHOT_SURFACES_NAME, TARGETS, WALKIE_R02 } from '../config/level';
import type { HitZone } from '../config/combat';
import type { Vec3 } from '../config/level';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { propHasLoot } from './whiteboxLoot';
import { isDoorOpen } from './whiteboxInteractions';

interface BoxProps {
  name: string;
  position: Vec3;
  size: Vec3;
  color: string;
  castShadow?: boolean;
  emissiveIntensity?: number;
}

function Box({ name, position, size, color, castShadow = true, emissiveIntensity = 0 }: BoxProps) {
  return (
    <mesh name={name} position={position} castShadow={castShadow} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.88} emissive={color} emissiveIntensity={emissiveIntensity} />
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

function WalkieMarker() {
  const indicator = useRef<MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (indicator.current) indicator.current.emissiveIntensity = 0.18 + 2.4 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 6)) ** 5;
  });
  return (
    <group name={WALKIE_R02.id} position={WALKIE_R02.position}>
      <Box name="对讲机外壳" position={[0, 0, 0]} size={WALKIE_R02.size} color={WALKIE_R02.color} />
      <mesh position={[0.06, 0.097, -0.08]}>
        <boxGeometry args={[0.07, 0.015, 0.04]} />
        <meshStandardMaterial ref={indicator} color="#9fb187" emissive="#bad174" />
      </mesh>
    </group>
  );
}

function SampleSign({ text, position }: { text: string; position: Vec3 }) {
  const material = useRef<MeshBasicMaterial>(null);
  useEffect(() => {
    const surface = material.current;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const context = canvas.getContext('2d');
    if (!context || !surface) return;
    context.fillStyle = '#242c2b';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = '#9e9e86';
    context.lineWidth = 3;
    context.strokeRect(4, 4, 248, 72);
    context.font = 'bold 40px system-ui';
    context.textBaseline = 'middle';
    context.textAlign = 'center';
    context.fillStyle = '#e6d6a7';
    context.fillText(text, 128, 42);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    surface.map = texture;
    surface.needsUpdate = true;
    return () => {
      surface.map = null;
      texture.dispose();
    };
  }, [text]);
  return (
    <mesh name={text} position={position}>
      <planeGeometry args={[1.26, 0.39]} />
      <meshBasicMaterial ref={material} />
    </mesh>
  );
}

function WhiteboxMarkers() {
  const collected = useGameStore((state) => state.flags.collectedLootIds);
  const safeOpened = useGameStore((state) => state.flags.r03SafeOpened);
  const returned = useInventoryStore((state) => state.returnedLoot);
  const visible = PROPS.filter((prop) => {
    if (prop.solid || prop.id === WALKIE_R02.id || (prop.id === SAFE_CONTENTS_R03.id && !safeOpened)) return false;
    return !prop.loot || propHasLoot(prop, collected, returned);
  });
  return (
    <>
      {visible.map((prop) => (
        <Box key={prop.id} name={prop.id} {...prop} emissiveIntensity={prop.documentId || prop.loot ? 0.16 : 0} />
      ))}
      <WalkieMarker />
      {Object.values(SAMPLE_CLUES).map(({ text, position }) => <SampleSign key={text} text={text} position={position} />)}
    </>
  );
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
      <WhiteboxMarkers />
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
