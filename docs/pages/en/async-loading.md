Not every world comes from a formula. Voxels can come from a server, a file or a sensor. This chapter shows four ways to do that, with the geo-voxels example, which fetches data from Google Maps.

The generator is synchronous: when `generate` runs, the data must already be in the chunk worker's memory. The asynchronous work happens **before** it. Meanwhile, the page and the engine worker stay free.

## Choosing a way

| Situation | Way |
| --- | --- |
| A fixed area, downloaded once | [Wait for the whole set](#whole-area-geo-voxels) |
| A large area, in pieces | [One tile per region](#in-tiles-on-demand) |
| A file opened by the user | [Send the volume to the workers](#volume-sent-by-message) |
| Data that keeps arriving | [Write into loaded chunks](#live-data) |

## Whole area: geo-voxels

The `examples/geo-voxels` example shows real places, such as Avenida Paulista in São Paulo, from Google Photorealistic 3D Tiles. The area is 300 × 300 m and 160 m tall, with 1 m voxels.

1. The chunk worker receives a job and, before passing it to the engine, waits for `ensurePresetLoaded`.
2. The first time, the code walks down the tile tree, picks tiles with enough detail and downloads up to 16 files at once.
3. The triangles are converted to a local plane in metres and marked on the voxel grid, with the colour of the photo.
4. The volume is stored in IndexedDB. On the next visit it opens without the network.
5. The job goes on to the engine, and the generator simply reads the volume.

Progress reaches the page through a `BroadcastChannel`, with the phases `tileset`, `downloading`, `solidifying`, `ready` and `error`. The user sees a bar instead of an empty screen.

The example uses `workerCount: 1`, because each worker would download and keep its own copy of the volume.

> [!nota] Geo-voxels downloads the whole area and then generates the chunks. It does not fetch new regions as the user walks. For that, use the tile approach.

### API key

The example reads the key from `VITE_GOOGLE_MAPS_API_KEY`, in a `.env` file that is not committed. Without a key, it shows a simple fallback volume.

> [!aviso] Every `VITE_` variable is copied into the code the browser downloads. Restrict the key to your domains in the Google console and set a usage limit. Also check Google's terms on caching tiles.

## In tiles, on demand

Here each chunk waits only for the tile it needs. The camera moves, the engine requests new chunks, and the tiles arrive over the network.

@code async.chunk.worker.ts | chunk.worker.ts

Four precautions make this code work:

- **Always answer.** The worker only gets another job after returning the current one. If `fetch` fails and the error is not handled, that worker stops for good. That is why `catch` returns `null`, and the chunk comes out empty.
- **Store the promise.** Several chunks ask for the same tile. With the promise in the map, it is downloaded once per worker.
- **Do not wait on rebuilds.** When `existingBlocks` is present, the job only rebuilds the mesh of an edited chunk.
- **`workerCount` limits the downloads.** Each worker waits for one tile at a time. If the network is the bottleneck, raise the number. If memory is, lower it.

For long sessions, also cap the tile map by dropping the oldest entries.

## Volume sent by message

When the data starts in the engine worker, such as a file the user opened, it can hand it to the chunk workers. The [lidar](practical#drone-lidar) example works this way:

1. `createChunkWorker` keeps every worker it creates in a list.
2. The plugin converts the file and sends the volume to all of them with `postMessage`.
3. The chunk worker separates that message from the engine's jobs.
4. `ctx.world.reset()` rebuilds the world. Messages arrive in order, so the new chunks already read the new volume.

## Live data

For a sensor or a simulation that never stops, write straight into the loaded chunks, within a time limit per step:

@code live.plugin.ts

A write to a chunk that is not loaded yet is ignored. The plugin keeps the voxels per chunk and applies them again on the `chunk:ready` event, which also restores them after an unload.
