// Updated after scripts/build-blender-assets.sh verifies the output.
export const GENERATED_ASSETS = {
  level: '/assets/cold-storage-b2.glb',
  props: '/assets/props-pack.glb',
  zombie: '/assets/zombie-staff.glb',
  boss: '/assets/zombie-supervisor.glb',
  player: '/assets/player-chenyu.glb',
  pistol: undefined,
  shotgun: undefined,
  ktx2: undefined,
} satisfies Record<'level' | 'props' | 'zombie' | 'boss' | 'player' | 'pistol' | 'shotgun' | 'ktx2', string | undefined>;
