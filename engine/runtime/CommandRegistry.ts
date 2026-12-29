import type { EngineContext } from './EngineRuntime';

export type CommandHandler = (args: string[], ctx: EngineContext) => void;

export interface CommandMeta {
  /** Argument syntax displayed in `/help`, e.g. `'<x> <y> <z>'`. */
  usage?: string;
  /** Short description displayed in `/help <command>`. */
  description?: string;
  /** Hides internal lifecycle commands (such as `/start`) from `/help`. */
  hidden?: boolean;
}

export interface CommandEntry extends CommandMeta {
  name: string;
  aliases: string[];
}

/**
 * Slash commands (`/tp 0 40 0`) executed inside the engine worker.
 * Registering an existing name replaces its handler, so applications can override core commands.
 */
export class CommandRegistry {
  private readonly handlers = new Map<string, CommandHandler>();
  private entryList: CommandEntry[] = [];

  public register(names: string | string[], handler: CommandHandler, meta?: CommandMeta): void {
    const raw = Array.isArray(names) ? names : [names];
    const unique = Array.from(new Set(raw.map(normalize)));
    if (unique.length === 0) return;

    const overridden = new Set(unique);
    for (const name of unique) {
      this.handlers.set(name, handler);
    }

    const nextEntries: CommandEntry[] = [];
    for (const entry of this.entryList) {
      const remaining = [entry.name, ...entry.aliases].filter((n) => !overridden.has(n));
      if (remaining.length > 0) {
        nextEntries.push({
          ...entry,
          name: remaining[0],
          aliases: remaining.slice(1)
        });
      }
    }

    nextEntries.push({
      name: unique[0],
      aliases: unique.slice(1),
      usage: meta?.usage,
      description: meta?.description,
      hidden: meta?.hidden
    });

    this.entryList = nextEntries;
  }

  public has(name: string): boolean {
    return this.handlers.has(normalize(name));
  }

  /** Returns false when no handler is registered for the command. */
  public execute(name: string, args: string[], ctx: EngineContext): boolean {
    const handler = this.handlers.get(normalize(name));
    if (!handler) return false;
    handler(args, ctx);
    return true;
  }

  public list(): string[] {
    return Array.from(this.handlers.keys());
  }

  public entries(): CommandEntry[] {
    return this.entryList.map((e) => ({ ...e, aliases: [...e.aliases] }));
  }

  public getEntry(name: string): CommandEntry | undefined {
    const target = normalize(name);
    const found = this.entryList.find((e) => e.name === target || e.aliases.includes(target));
    return found ? { ...found, aliases: [...found.aliases] } : undefined;
  }
}

function normalize(name: string): string {
  const lower = name.trim().toLowerCase();
  return lower.startsWith('/') ? lower : `/${lower}`;
}
