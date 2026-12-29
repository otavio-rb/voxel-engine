/**
 * Main-thread API. Import from `@voxel/engine` in the page script.
 * Worker-side APIs live in `@voxel/engine/worker` and `@voxel/engine/chunk-worker`.
 */
export {
  VoxelEngine,
  type VoxelEngineOptions,
  type EngineStats
} from './core/VoxelEngine';
export { EventEmitter, type EventCallback } from './core/EventEmitter';
export {
  createOrbitCameraRig,
  type OrbitCameraRig,
  type OrbitCameraRigOptions
} from './camera/OrbitCameraRig';
export {
  blockRegistry,
  BlockRegistry,
  SURFACE_TYPE_ID,
  type BlockConfig,
  type BlockSurfaceType,
  type FluidBlockConfig,
  type FluidReactionRule,
  type MicrovoxelBuilderContext,
  type MicrovoxelMeshBuilder
} from './blocks/BlockRegistry';
export {
  GamepadInput,
  PAD_BUTTONS,
  padBrand,
  shapeStick,
  type GamepadInputOptions,
  type PadBrand,
  type PadButton,
  type PadFrame,
  type PadLike,
  type StickOptions
} from './input/GamepadInput';
export { SpatialAudio, type SoundDesign, type SpatialAudioOptions } from './audio/SpatialAudio';
export * as synth from './audio/synth';

export type { VoxelEditEvent } from './world/VoxelTool';
export type { ChunkErrorEvent } from './world/ProceduralWorld';
