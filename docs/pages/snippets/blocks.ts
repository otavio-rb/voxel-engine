import { blockRegistry } from '@voxel/engine/chunk-worker';

export function registerBlocks(): void {
  blockRegistry.register({ id: 1, name: 'stone', color: 0x8a8d93, surfaceType: 'stone', roughness: 0.9 });
  blockRegistry.register({ id: 2, name: 'ice', color: 0x9fd8ff, slipperiness: 0.98 });
  blockRegistry.register({ id: 3, name: 'glass', color: 0xbfe6ff, opaque: false, transparent: true, lightOpacity: 1 });
  blockRegistry.register({ id: 4, name: 'lamp', color: 0xffcc66, luminance: 14 });
  blockRegistry.register({
    id: 5, name: 'grass blades', color: 0x6aa84f, solid: false, opaque: false, meshType: 'microvoxel',
    meshBuilder: ({ wx, wy, wz, addBox }) => {
      addBox(wx + 0.3, wy, wz + 0.3, wx + 0.4, wy + 0.7, wz + 0.4, 0.42, 0.66, 0.31);
      addBox(wx + 0.6, wy, wz + 0.5, wx + 0.7, wy + 0.5, wz + 0.6, 0.38, 0.6, 0.28);
    }
  });
}
