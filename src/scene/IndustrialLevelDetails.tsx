import { DoubleSide } from 'three';
import type { Texture } from 'three';
import { useGameStore } from '../store/useGameStore';

export function CabinetIndicators() {
  const powered = useGameStore((state) => state.flags.powerRestored);
  return (
    <group name="应急枪柜电源指示灯" position={[4.348, 1.7, -2.2]}>
      <mesh position={[0, 0, 0.075]}>
        <boxGeometry args={[0.025, 0.065, 0.085]} />
        <meshStandardMaterial color="#571d19" emissive="#ff3219" emissiveIntensity={powered ? 0.05 : 2.8} />
      </mesh>
      <mesh position={[0, 0, -0.075]}>
        <boxGeometry args={[0.025, 0.065, 0.085]} />
        <meshStandardMaterial color="#254932" emissive="#45ff92" emissiveIntensity={powered ? 2.8 : 0.05} />
      </mesh>
    </group>
  );
}

function DarkroomDetails() {
  return (
    <>
      <group name="暗房安全灯罩" position={[-16.4, 2.92, -6]}>
        <mesh position={[0, 0.11, 0]}>
          <boxGeometry args={[1.28, 0.22, 0.27]} />
          <meshStandardMaterial color="#52372e" metalness={0.34} />
        </mesh>
        <mesh position={[0, -0.025, 0]}>
          <boxGeometry args={[1.23, 0.06, 0.22]} />
          <meshStandardMaterial color="#962e20" emissive="#ff4a29" emissiveIntensity={1.5} />
        </mesh>
      </group>
      <group name="老式磁带机" position={[-18.67, 0.9, -8.52]} rotation={[0, -0.09, 0]}>
        <mesh position={[0, 0.115, 0]}>
          <boxGeometry args={[0.57, 0.23, 0.24]} />
          <meshStandardMaterial color="#34302a" roughness={0.77} />
        </mesh>
        <mesh position={[0.045, 0.115, 0.125]}>
          <boxGeometry args={[0.27, 0.11, 0.015]} />
          <meshStandardMaterial color="#a78b65" roughness={0.42} />
        </mesh>
        <mesh position={[-0.19, 0.115, 0.126]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.078, 0.078, 0.02, 12]} />
          <meshStandardMaterial color="#191919" roughness={0.97} />
        </mesh>
        <mesh position={[0.01, 0.256, -0.035]}>
          <boxGeometry args={[0.31, 0.035, 0.095]} />
          <meshStandardMaterial color="#777564" />
        </mesh>
      </group>
    </>
  );
}

function BentCrowbar() {
  return (
    <group name="砸弯的撬棍" position={[11.25, 0.035, -2.45]} rotation={[0, 0.37, 0]}>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.026, 0.026, 0.66, 8]} />
        <meshStandardMaterial color="#722e26" metalness={0.6} roughness={0.52} />
      </mesh>
      <mesh position={[0.38, 0, -0.075]} rotation={[0, 0.94, Math.PI / 2]}>
        <cylinderGeometry args={[0.024, 0.024, 0.2, 8]} />
        <meshStandardMaterial color="#543d35" metalness={0.72} roughness={0.44} />
      </mesh>
      <mesh position={[0.42, 0, -0.16]} rotation={[0, 1.8, 0]}>
        <boxGeometry args={[0.1, 0.03, 0.065]} />
        <meshStandardMaterial color="#77777a" metalness={0.7} roughness={0.49} />
      </mesh>
    </group>
  );
}

function OfficeDetails() {
  return (
    <>
      <group name="主任办公室磨砂玻璃" position={[10.93, 0, -9.28]}>
        <mesh position={[0, 1.23, 0]} receiveShadow>
          <boxGeometry args={[1.8, 1.92, 0.028]} />
          <meshStandardMaterial color="#90aeb7" transparent opacity={0.32} roughness={0.84}
            metalness={0.08} depthWrite={false} />
        </mesh>
        <mesh position={[0, 0.14, 0]}>
          <boxGeometry args={[1.85, 0.27, 0.09]} />
          <meshStandardMaterial color="#58646b" metalness={0.44} />
        </mesh>
        <mesh position={[0, 2.2, 0]}>
          <boxGeometry args={[1.85, 0.06, 0.07]} />
          <meshStandardMaterial color="#69757d" metalness={0.44} />
        </mesh>
      </group>
      <group name="结冰黑咖啡" position={[6.68, 0.98, -8.85]}>
        <mesh position={[0, 0.07, 0]} receiveShadow>
          <cylinderGeometry args={[0.086, 0.064, 0.14, 16, 1, true]} />
          <meshStandardMaterial color="#a9a699" side={DoubleSide} roughness={0.47} />
        </mesh>
        <mesh position={[0, 0.126, 0]}>
          <cylinderGeometry args={[0.077, 0.077, 0.014, 16]} />
          <meshStandardMaterial color="#312b24" roughness={0.22} />
        </mesh>
        <mesh position={[0.083, 0.078, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.042, 0.012, 6, 12]} />
          <meshStandardMaterial color="#a9a699" roughness={0.49} />
        </mesh>
      </group>
    </>
  );
}

export function IndustrialLevelDetails({ stain }: { stain: Texture }) {
  return (
    <group name="冷库环境叙事">
      <mesh name="拖向西侧的半干血迹" position={[-3.45, 0.008, -1.05]}
        rotation={[-Math.PI / 2, 0, -0.15]} receiveShadow>
        <planeGeometry args={[2.72, 0.82]} />
        <meshStandardMaterial map={stain} roughness={0.67} transparent depthWrite={false} />
      </mesh>
      <CabinetIndicators />
      <DarkroomDetails />
      <BentCrowbar />
      <OfficeDetails />
    </group>
  );
}
