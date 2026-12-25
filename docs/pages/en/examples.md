All of them run with `npm run dev`, on port 5173. Their interfaces are in Portuguese.

| Example | Address | What it teaches |
| --- | --- | --- |
| Lidar | `/examples/lidar/` | Real data, measurements and a volume sent to the workers |
| Fluid lab | `/examples/fluid-lab/` | Simulation outside a world, with an orbit camera |
| Geo-voxels | `/examples/geo-voxels/` | Asynchronous loading from Google 3D Tiles |
| Tiny-voxels | `/examples/tiny-voxels/` | 4 cm voxels, raymarch, sculpting and fluids |
| Game | `/` | Dimensions, weather, creatures, interface and multiplayer |

## Lidar

A small application, with one file per responsibility. It is the best starting point for showing your own data. See [Practical applications](practical#drone-lidar).

## Fluid lab

Uses the simulator and Three.js, without an engine worker. See [Fluid simulation](fluid-simulation).

## Geo-voxels

Avenida Paulista, Trianon Park, Christ the Redeemer and the National Congress in 1 m voxels. It needs a Google Maps key with the Map Tiles API enabled, in a `.env` file:

```
VITE_GOOGLE_MAPS_API_KEY=your-key
```

See [Asynchronous loading](async-loading#whole-area-geo-voxels).

## Tiny-voxels

A procedural world with 25 voxels per metre. The `VITE_VOXELS_PER_METER` variable changes the resolution. The decisions on memory and range are explained in `examples/tiny-voxels/README.md`, in Portuguese.

## Game

Uses almost everything in the engine: dimensions, generators, entities, effects and custom commands. The multiplayer server is separate:

```
npm run server
```

It relays positions and edits over WebSocket. It is part of the example, not of the engine.
