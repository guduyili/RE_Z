import { ASSET_URLS } from '../config/assetUrls';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { CanvasTexture, SRGBColorSpace } from 'three';
import type { Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D } from 'three';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { DOORS, getDoorPanel, LEVEL_BOXES, PROPS, SAMPLE_CLUES, SHOT_SURFACES_NAME, TARGETS, WALKIE_R02 } from '../config/level';
import type { HitZone } from '../config/combat';
import { getDoorTransform, stepDoorOpenProgress } from '../engine/doorAnimation';
import { runtimeState } from '../engine/runtimeState';
import type { DoorId, Vec3 } from '../config/level';
import { useGameStore } from '../store/useGameStore';
import { useInventoryStore } from '../store/useInventoryStore';
import { useLoadingStore } from '../store/useLoadingStore';
import { createPropCollection } from './characterAssetLoader';
import { useOptionalGlb } from './useOptionalGlb';
import { CabinetIndicators, IndustrialLevelDetails } from './IndustrialLevelDetails';
import { createArchitectureBatches, createIndustrialDetailBatches, industrialBoxGeometry } from './industrialGeometry';
import type { IndustrialFinish } from './industrialGeometry';
import { createDragStainTexture, createProceduralMaterials } from './proceduralMaterials';
import type { PbrTextures } from './proceduralMaterials';
import type { ParsedBlenderLevel } from './levelParser';
import { visibleLevelProps } from './whiteboxLoot';
import { isDoorOpen } from './whiteboxInteractions';

interface BoxProps {
  name: string;
  position: Vec3;
  size: Vec3;
  color: string;
  castShadow?: boolean;
  emissiveIntensity?: number;
  surface?: PbrTextures;
  template?: Object3D;
}

function Box({ name, position, size, color, castShadow = true, emissiveIntensity = 0, surface, template }: BoxProps) {
  if (template) return <group name={name} position={position}><primitive object={template} /></group>;
  return (
    <mesh name={name} position={position} castShadow={castShadow} receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={surface ? 1 : 0.88} metalness={surface ? 0.48 : 0}
        map={surface?.baseColor} roughnessMap={surface?.roughnessMap} bumpMap={surface?.bumpMap}
        bumpScale={0.012} emissive={color} emissiveIntensity={emissiveIntensity} />
    </mesh>
  );
}

const targetZones: readonly { hitZone: HitZone; position: Vec3; size: Vec3; color: string }[] = [
  { hitZone: 'legs', position: [0, 0.35, 0], size: [0.37, 0.7, 0.28], color: '#a08c6b' },
  { hitZone: 'torso', position: [0, 1.035, 0], size: [0.59, 0.67, 0.31], color: '#c1a774' },
  { hitZone: 'head', position: [0, 1.55, 0], size: [0.33, 0.36, 0.31], color: '#e2c194' },
];

function DoorPanel({ name, size, color, steel }: { name: string; size: Vec3; color: string; steel: PbrTextures }) {
  const mesh = useRef<Mesh>(null);
  const [width, height, depth] = size;
  useEffect(() => {
    const door = mesh.current;
    if (!door) return;
    const adjusted = industrialBoxGeometry([width, height, depth], [0, height / 2, 0], 'steel', color);
    const previous = door.geometry;
    door.geometry = adjusted;
    return () => {
      door.geometry = previous;
      adjusted.dispose();
    };
  }, [width, height, depth, color]);
  return (
    <mesh name={name} ref={mesh} castShadow receiveShadow>
      <IndustrialMaterial finish="steel" textures={steel} />
    </mesh>
  );
}

function MovingPanel({ id, open, label, size, color, steel }: {
  id: DoorId; open: boolean; label: string; size: Vec3; color: string; steel?: PbrTextures;
}) {
  const pivot = useRef<Group>(null);
  const edge = size[0] / 2;
  const applied = useRef(-1);
  useFrame((_, delta) => {
    if (!pivot.current) return;
    const { doorProgress } = runtimeState;
    const mode = useGameStore.getState().mode;
    const advancing = mode === 'PLAYING' || mode === 'CLEAR';
    const progress = advancing
      ? stepDoorOpenProgress(doorProgress[id], open, Math.min(delta, 0.1))
      : doorProgress[id];
    if (applied.current === progress) return;
    const { rotationY, offsetX, offsetY } = getDoorTransform(id, progress);
    pivot.current.position.set(edge + offsetX, offsetY, 0);
    pivot.current.rotation.y = rotationY;
    if (progress > 0.01 || progress === 0) pivot.current.userData.doorMoved = progress > 0;
    applied.current = doorProgress[id] = progress;
  });
  return (
    <group ref={pivot} position={[edge, 0, 0]}>
      <group position={[-edge, 0, 0]}>
        {steel ? <DoorPanel name={label} size={size} color={color} steel={steel} />
          : <Box name={label} position={[0, 0, 0]} size={size} color={color} />}
      </group>
    </group>
  );
}

export function LevelDoors({ steel, anchors }: { steel?: PbrTextures; anchors?: ParsedBlenderLevel['doors'] }) {
  const flags = useGameStore((state) => state.flags);
  const cleared = useGameStore((state) => state.mode === 'CLEAR');
  return DOORS.map((door) => {
    const anchor = anchors?.[door.id];
    if (anchors && !anchor) return null;
    const open = isDoorOpen(door.id, flags, cleared);
    const panel = getDoorPanel(door);
    const [x, y, z] = anchor?.position ?? door.position;
    const yaw = anchor?.yaw ?? (door.axis === 'z' ? Math.PI / 2 : 0);
    const size: Vec3 = [door.width, door.height, Math.min(panel.size[0], panel.size[2])];
    return (
      <group key={door.id} name={door.id} position={[x, y + door.height / 2, z]} rotation={[0, yaw, 0]}>
        {!open && <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={halfExtents(size)} />
        </RigidBody>}
        <MovingPanel id={door.id} label={door.label} open={open} size={size} color={panel.color} steel={steel} />
      </group>
    );
  });
}

function WalkieMarker({ template }: { template?: Object3D }) {
  const indicator = useRef<MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (indicator.current) indicator.current.emissiveIntensity = 0.18 + 2.4 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 6)) ** 5;
  });
  return (
    <group name={WALKIE_R02.id} position={WALKIE_R02.position}>
      <Box template={template} name="对讲机外壳" position={[0, 0, 0]} size={WALKIE_R02.size} color={WALKIE_R02.color} castShadow={false} />
      <mesh position={[0.06, 0.097, -0.08]} receiveShadow castShadow={false}>
        <boxGeometry args={[0.07, 0.015, 0.04]} />
        <meshStandardMaterial ref={indicator} color="#9fb187" emissive="#bad174" />
      </mesh>
    </group>
  );
}

function SampleSign({ text, position, notice = false }: { text: string; position: Vec3; notice?: boolean }) {
  const material = useRef<MeshBasicMaterial>(null);
  useEffect(() => {
    const surface = material.current;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const context = canvas.getContext('2d');
    if (!context || !surface) return;
    context.fillStyle = notice ? '#a79b82' : '#242c2b';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = notice ? '#6f2923' : '#9e9e86';
    context.lineWidth = 3;
    context.strokeRect(4, 4, 248, 72);
    context.font = notice ? 'bold 27px system-ui' : 'bold 40px system-ui';
    context.textBaseline = 'middle';
    context.textAlign = 'center';
    context.fillStyle = notice ? '#522820' : '#e6d6a7';
    context.fillText(text, 128, 42);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    surface.map = texture;
    surface.needsUpdate = true;
    return () => {
      surface.map = null;
      texture.dispose();
    };
  }, [text, notice]);
  return (
    <mesh name={text} position={position}>
      <planeGeometry args={[1.26, 0.39]} />
      <meshBasicMaterial ref={material} />
    </mesh>
  );
}

function WhiteboxMarkers({ frost, templates }: { frost?: PbrTextures; templates?: ReadonlyMap<string, Object3D> }) {
  const collected = useGameStore((state) => state.flags.collectedLootIds);
  const safeOpened = useGameStore((state) => state.flags.r03SafeOpened);
  const returned = useInventoryStore((state) => state.returnedLoot);
  const visible = visibleLevelProps(safeOpened, collected, returned);
  return (
    <>
      {visible.map((prop) => (
        <Box key={prop.id} name={prop.id} template={templates?.get(prop.id)} {...prop}
          emissiveIntensity={prop.documentId || prop.loot ? 0.16 : 0}
          castShadow={!(prop.loot || prop.documentId || prop.adaptive || prop.id === 'PROP_SAVEBOOK_R04')}
          surface={prop.id === 'PROP_FUSEBOX_R05' ? frost : undefined} />
      ))}
      <WalkieMarker template={templates?.get(WALKIE_R02.id)} />
      <SampleSign text="封锁令 · 未发出" position={[5.7, 1.74, -10.91]} notice />
      {Object.values(SAMPLE_CLUES).map(({ text, position }) => <SampleSign key={text} text={text} position={position} />)}
    </>
  );
}

function halfExtents([x, y, z]: Vec3): Vec3 {
  return [x / 2, y / 2, z / 2];
}

function IndustrialMaterial({ finish, textures }: { finish: IndustrialFinish; textures: PbrTextures }) {
  const metal = finish === 'steel' || finish === 'frost';
  return (
    <meshStandardMaterial vertexColors map={textures.baseColor} roughnessMap={textures.roughnessMap}
      bumpMap={textures.bumpMap} roughness={1} bumpScale={metal ? 0.012 : 0.028}
      metalness={finish === 'steel' ? 0.62 : finish === 'frost' ? 0.42 : 0.02} />
  );
}

function createWhiteboxLook() {
  const architecture = createArchitectureBatches();
  const details = createIndustrialDetailBatches();
  const stain = createDragStainTexture();
  return {
    architecture, details, stain,
    dispose() {
      for (const { geometry } of [...architecture, ...details]) geometry.dispose();
      stain.dispose();
    },
  };
}

function useWhiteboxLook() {
  const [look, setLook] = useState<ReturnType<typeof createWhiteboxLook>>();
  useEffect(() => {
    const assets = createWhiteboxLook();
    setLook(assets);
    return () => assets.dispose();
  }, []);
  return look;
}

function TargetMarkers() {
  return TARGETS.map(({ room, position }) => (
    <group key={room} name={`白盒标靶 ${room}`} position={position}>
      {targetZones.map(({ hitZone, position, size, color }) => (
        <mesh key={hitZone} position={position} castShadow receiveShadow userData={{ isShootableTarget: true, hitZone }}>
          <boxGeometry args={size} />
          <meshStandardMaterial color={color} emissive="#513415" emissiveIntensity={0.22} roughness={0.8} />
        </mesh>
      ))}
    </group>
  ));
}

const solidProps = PROPS.filter(({ solid }) => solid);

type Materials = ReturnType<typeof createProceduralMaterials>;

function WhiteboxStructure({ materials, children }: { materials?: Materials; children: React.ReactNode }) {
  const look = useWhiteboxLook();
  return (
    <>
      <group name={SHOT_SURFACES_NAME}>
        <RigidBody type="fixed" colliders={false} name="B2 结构">
          {[...LEVEL_BOXES, ...solidProps].map(({ id, position, size }) => (
            <CuboidCollider key={id} position={position} args={halfExtents(size)} />
          ))}
        </RigidBody>
        {materials && look?.architecture.map(({ finish, geometry, castShadow }) => (
          <mesh key={finish} geometry={geometry} receiveShadow castShadow={castShadow}>
            <IndustrialMaterial finish={finish} textures={materials[finish]} />
          </mesh>
        ))}
        {children}
      </group>
      {materials && look?.details.map(({ finish, geometry }) => (
        <mesh key={finish} geometry={geometry} receiveShadow>
          <IndustrialMaterial finish={finish} textures={materials[finish]} />
        </mesh>
      ))}
      {look && <IndustrialLevelDetails stain={look.stain} />}
    </>
  );
}

function WhiteboxColliders({ children }: { children: React.ReactNode }) {
  return (
    <group name={SHOT_SURFACES_NAME}>
      <RigidBody type="fixed" colliders={false} name="B2 结构">
        {[...LEVEL_BOXES, ...solidProps].map(({ id, position, size }) => (
          <CuboidCollider key={id} position={position} args={halfExtents(size)} />
        ))}
      </RigidBody>
      {children}
    </group>
  );
}

interface LevelProps {
  children?: React.ReactNode;
  anchors?: ParsedBlenderLevel['doors'];
  loading?: boolean;
}

export function LevelWithInteractions({ children, anchors, loading = false }: LevelProps) {
  const [materials, setMaterials] = useState<Materials>();
  useEffect(() => {
    const assets = createProceduralMaterials();
    setMaterials(assets);
    return () => assets.dispose();
  }, []);
  const templates = useOptionalGlb(ASSET_URLS.props, createPropCollection, useLoadingStore.getState().markPropsReady)?.templates;
  const interactions = (
    <>
      {solidProps.map((prop) => <Box key={prop.id} name={prop.id} template={templates?.get(prop.id)} {...prop} />)}
      <LevelDoors anchors={anchors} steel={materials?.steel} />
      <WhiteboxMarkers templates={templates} frost={materials?.frost} />
      <TargetMarkers />
    </>
  );
  if (!children) {
    if (loading) return <WhiteboxColliders>{interactions}</WhiteboxColliders>;
    return <WhiteboxStructure materials={materials}>{interactions}</WhiteboxStructure>;
  }
  return (
    <>
      <group name={SHOT_SURFACES_NAME}>{children}{interactions}</group>
      <CabinetIndicators />
    </>
  );
}
