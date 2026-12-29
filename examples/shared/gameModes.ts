import type { EngineContext, EnginePlugin } from '@voxel/engine/worker';

/** Criativo e sobrevivencia, por cima do voo da engine: substitui `/fly` e `/walk` e cria `/gamemode`. */
export const gameModesPlugin: EnginePlugin = {
  name: 'game-modes',
  setup({ commands }) {
    const say = (ctx: EngineContext, text: string) => ctx.emitToMain('chat:message', { text });
    const setMode = (ctx: EngineContext, creative: boolean, silent = false) => {
      if (!ctx.player) return;
      ctx.setFlight(creative);
      if (!silent) say(ctx, creative ? 'Modo criativo (voo) ativado.' : 'Modo sobrevivencia ativado.');
    };

    commands.register(['/fly', '/creative', '/criativo'], (args, ctx) => {
      setMode(ctx, true, args.includes('--silent'));
    }, {
      description: 'Ativa voo livre / modo criativo (sem colisao).'
    });

    commands.register(['/walk', '/survival', '/sobrevivencia'], (args, ctx) => {
      setMode(ctx, false, args.includes('--silent'));
    }, {
      description: 'Ativa modo sobrevivencia com gravidade e colisao.'
    });

    commands.register(['/gamemode', '/gm'], (args, ctx) => {
      const mode = args[0]?.toLowerCase();
      if (!mode) {
        const current = ctx.player?.getMode() === 'normal' ? 'survival' : 'creative';
        say(ctx, `Modo atual: ${current}. Use /gamemode <survival|creative|0|1>.`);
      } else if (['0', 's', 'survival', 'sobrevivencia', 'walk', 'normal'].includes(mode)) {
        setMode(ctx, false);
      } else if (['1', 'c', 'creative', 'criativo', 'fly', 'debug'].includes(mode)) {
        setMode(ctx, true);
      } else {
        say(ctx, 'Modo invalido. Use: /gamemode <survival|creative|0|1>.');
      }
    }, {
      usage: '<survival|creative|0|1>',
      description: 'Alterna entre modo sobrevivencia e modo criativo.'
    });
  }
};
