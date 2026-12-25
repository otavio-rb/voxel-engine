Commands are text. Run them from the page with `engine.sendCommand('/time', ['noon'])`, or connect them to a chat of your own. Replies arrive in the `chat:message` event, in Portuguese.

## World and player

| Command | Effect |
| --- | --- |
| `/help` | Lists the commands |
| `/time <hour>` | `day`, `noon`, `sunset`, `night`, `midnight`, or an angle in radians |
| `/fly`, `/walk` | Fly without collision, or walk |
| `/gamemode <mode>` | `survival` walks, `creative` flies |
| `/tp <x> <y> <z>` | Teleports |
| `/spawn` | Returns to the starting point |
| `/regen [type]` | Rebuilds the world, or loads another |
| `/set render distance <n>` | Horizontal range, in chunks |
| `/set player gravity <n>` | Player gravity |
| `/set chunk height <n>` | Chunk height, in older worlds |
| `/fluid [mode]` | See [Fluids](fluids#controlling-at-run-time) |

## Image

| Command | Effect |
| --- | --- |
| `/shaders <level>` | `off`, `low`, `medium`, `high`, `ultra` or `on`. With nothing, turns off |
| `/resolution [auto\|off\|0.25 to 1]` | Internal resolution |
| `/tonemap <curve>` | `aces`, `agx`, `hable` or `reinhard` |
| `/exposure`, `/temperature`, `/grain`, `/vignette` | Colour and film adjustments |
| `/bloom`, `/ssao`, `/godrays`, `/postfx` | Turns each effect on, off and tunes it |
| `/shadows`, `/shadowsoft`, `/shadowstep`, `/shadowsnap` | Sun shadows |
| `/bobbing` | Camera sway while walking |

## Diagnostics

| Command | Effect |
| --- | --- |
| `/wireframe` | Shows the chunk meshes |
| `/brickmap` | Writes raymarch memory use to the console |

`/help` shows the arguments of each one.

## Creating a command

@code plugin.ts

The first argument accepts a list of names, and the extra ones act as aliases. `description` and `usage` appear in `/help`. `ctx.commands.entries()` returns them all, to build an autocomplete.
