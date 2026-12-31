/**
 * Engine worker API: everything game plugins and content can build on.
 * The game's engine worker entry calls `runEngineWorker`.
 */
export {
  runEngineWorker,
  EngineContext,
  type EnginePlugin,
  type EngineWorkerOptions,
  type FixedUpdateEvent,
  type RenderEvent
} from './runtime/EngineRuntime';
export { CommandRegistry, type CommandHandler, type CommandMeta, type CommandEntry } from './runtime/CommandRegistry';

export { DynamicResolution, type DynamicResolutionOptions } from './render/DynamicResolution';
export { PostProcessor, type ScreenPass } from './render/PostProcessor';

export { EventEmitter, type EventCallback } from './core/EventEmitter';
export { GameLoop, type GameLoopOptions } from './core/GameLoop';
export { FrameLimiter } from './core/FrameLimiter';
export { FrameProfiler, type ProfilerSnapshot, type PhaseStats } from './core/FrameProfiler';

export {
  BlockRegistry,
  blockRegistry,
  AIR,
  SURFACE_TYPE_ID,
  type BlockConfig,
  type BlockSurfaceType,
  type BlockSway,
  type FluidBlockConfig,
  type FluidCurrent,
  type FluidReactionRule,
  type MicrovoxelBuilderContext,
  type MicrovoxelMeshBuilder
} from './blocks/BlockRegistry';

export { default as ProceduralWorld, type ProceduralWorldOptions, type ChunkReadyEvent, type ChunkErrorEvent, type SphereEditMode } from './world/ProceduralWorld';
export {
  VoxelTool,
  type VoxelAction,
  type VoxelEdit,
  type VoxelEditEvent,
  type VoxelToolOptions
} from './world/VoxelTool';
export { default as Sky } from './world/Sky';
export { blendEnvironment, clearEnvironment, type Environment } from './world/Environment';
export { Wind, WIND_GLSL, type WindOptions, type WindVector } from './world/Wind';
export type { WorldGenerator, ChunkContext, ChunkArea } from './world/WorldGenerator';
export { pieceKey, type VoxelVolume, type DenseVolume, type SparseVolume, type VoxelArray } from './world/generation/volume';
export { WorldGeneratorRegistry, worldGeneratorRegistry } from './world/WorldGeneratorRegistry';

export {
  DEFAULT_DIMENSION,
  type DimensionDefinition,
  type DimensionAtmosphere,
  type DimensionPhysics
} from './dimension/Dimension';
export { DimensionRegistry, dimensionRegistry } from './dimension/DimensionRegistry';

export { Entity, type EntityDimensions } from './entities/Entity';
export { EntityManager } from './entities/EntityManager';
export { SceneObject, SceneObjects, releaseObject } from './entities/SceneObject';
export { EntityRegistry, entityRegistry, type EntityFactory } from './entities/EntityRegistry';
export { VoxelEntity, type VoxelEntityOptions, type EntityBehavior } from './entities/VoxelEntity';
export {
  WalkBehavior, FlyBehavior, SwimBehavior,
  type WalkOptions, type FlyOptions, type SwimOptions
} from './entities/behaviors';
export {
  EntitySpawner, onGround, inAir, inWater,
  type EntitySpawnerOptions, type SpawnRule, type Habitat
} from './entities/EntitySpawner';
export { groundNear, fluidSurface, type TerrainWorld } from './entities/ground';

export { VoxelSculpt } from './models/VoxelSculpt';
export {
  VoxelModel, VoxelPose,
  type VoxelModelDefinition, type VoxelPart, type VoxelClip, type Vec3
} from './models/VoxelModel';
export { VoxelModelInstance, type PlayOptions, type LightSample } from './models/VoxelModelInstance';
export { VoxelModels, type VoxelModelsOptions, type VoxelModelWorld } from './models/VoxelModels';
export { SURFACE_LIGHT_GLSL, type SurfaceUniforms } from './render/surfaceLight';

export {
  KinematicBody,
  type BoxDimensions,
  type KinematicBodyOptions,
  type VoxelColliderWorld
} from './physics/AABBPhysics';
export { bodiesWithin, type BodyInReach } from './physics/bodies';
export { voxelPhysics, type PhysicsFactory, type PhysicsHost } from './physics/voxelPhysics';
export type { PhysicsWorld, PhysicsOptions, SpawnOptions, BodyImpact } from './physics/PhysicsWorld';
export type { LooseBody } from './physics/LooseBody';
export { solidPiece, type VoxelPiece } from './physics/VoxelPiece';
export type { PhysicsSolver, SolverBody, SolverFactory, SolverOptions } from './physics/PhysicsSolver';
export { raycastVoxel, raycastFromCamera, pointAhead, type VoxelRaycastHit, type VoxelWorldReader } from './physics/VoxelRaycaster';
export { default as WaterSimulator } from './physics/WaterSimulator';

export {
  default as Player,
  type PlayerMode,
  type PlayerOptions,
  MOVEMENT,
  scaleMovement,
  type MovementTable
} from './player/Player';
export type { Gait } from './player/Gait';

export {
  VoxelParticles,
  type ParticleOptions,
  type VoxelParticlesOptions,
  type ParticleWorld,
  type WindField,
  type Vec3Like
} from './effects/VoxelParticles';
export { BlockParticles, type BlockParticleRule, type BlockParticlesOptions } from './effects/BlockParticles';
export {
  SoundStage,
  type PlayOptions as SoundPlayOptions,
  type SoundBed,
  type SoundEmitter
} from './audio/SoundStage';
export { FallingWater, type FallingWaterOptions, type WaterSource } from './audio/FallingWater';
export { occlusion, openness } from './audio/acoustics';

export { default as RNG } from './utils/rng';
export * from './types';
