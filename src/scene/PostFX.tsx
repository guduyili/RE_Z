import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { useGraphicsStore } from '../store/useGraphicsStore';

export function PostFX() {
  const enabled = useGraphicsStore((state) => state.postFxEnabled);
  // The composer disables native tone mapping while mounted and restores it on unmount.
  if (!enabled) return null;
  return (
    <EffectComposer multisampling={0}>
      <Bloom intensity={0.35} luminanceThreshold={1.1} mipmapBlur />
      <Vignette eskil={false} offset={0.35} darkness={0.65} />
      <Noise opacity={0.035} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
