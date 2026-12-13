// Updated after scripts/build-blender-assets.sh verifies the output.
export const GENERATED_ASSETS = {
  level: '/assets/cold-storage-b2.glb',
  props: '/assets/props-pack.glb',
  pistol: undefined,
  shotgun: undefined,
  ktx2: undefined,
} satisfies Record<'level' | 'props' | 'pistol' | 'shotgun' | 'ktx2', string | undefined>;
