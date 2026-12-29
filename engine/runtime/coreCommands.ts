import { DynamicResolution } from '../render/DynamicResolution';
import type { EngineContext } from './EngineRuntime';

/** Commands every engine instance understands. Games may override any of them. */
export function registerCoreCommands(ctx: EngineContext): void {
  const { commands } = ctx;

  // The `start` hook fires once per session, even if `/start` is sent again on world re-creation.
  let startEmitted = false;
  commands.register('/start', (_args, ctx) => {
    ctx.started = true;
    if (startEmitted) return;
    startEmitted = true;
    ctx.emit('start');
  }, { hidden: true });

  commands.register(['/help', '/ajuda'], (args, ctx) => {
    const query = args[0];
    if (query) {
      const entry = ctx.commands.getEntry(query);
      if (!entry || entry.hidden) {
        ctx.emitToMain('chat:message', { text: `Comando desconhecido: ${query}. Use /help para listar todos.` });
        return;
      }
      const header = entry.usage ? `${entry.name} ${entry.usage}` : entry.name;
      const aliases = entry.aliases.length > 0 ? ` (aliases: ${entry.aliases.join(', ')})` : '';
      const desc = entry.description ? ` - ${entry.description}` : '';
      ctx.emitToMain('chat:message', { text: `${header}${aliases}${desc}` });
      return;
    }

    const visible = ctx.commands.entries()
      .filter((e) => !e.hidden)
      .sort((a, b) => a.name.localeCompare(b.name));

    const formatted = visible.map((e) => {
      const aliasSuffix = e.aliases.length > 0 ? ` (${e.aliases.join(', ')})` : '';
      return `${e.name}${aliasSuffix}`;
    });

    ctx.emitToMain('chat:message', {
      text: `Comandos disponiveis (${visible.length}):\n${formatted.join(', ')}\nUse /help <comando> para ver uso e detalhes.`
    });
  }, {
    usage: '[comando]',
    description: 'Lista todos os comandos disponiveis ou exibe detalhes de um comando.'
  });

  commands.register('/time', (args, ctx) => {
    const raw = args[0]?.toLowerCase() === 'set' ? args[1] : args[0];
    const phase = raw || 'noon';
    ctx.world.setTime(phase);
    ctx.emitToMain('chat:message', { text: `Horario definido para: ${phase}.` });
  }, {
    usage: '<day|noon|sunset|night|midnight|stop|start>',
    description: 'Define ou pausa o horario do dia.'
  });

  const setPlayerMode = (ctx: EngineContext, mode: 'debug' | 'normal', silent = false) => {
    if (!ctx.player) return;
    ctx.player.setMode(mode);
    ctx.emitToMain('player:mode', { mode });
    if (!silent) {
      ctx.emitToMain('chat:message', {
        text: mode === 'debug'
          ? 'Modo criativo (voo) ativado.'
          : 'Modo sobrevivencia ativado.'
      });
    }
  };

  commands.register(['/fly', '/creative', '/criativo'], (args, ctx) => {
    setPlayerMode(ctx, 'debug', args.includes('--silent'));
  }, {
    description: 'Ativa voo livre / modo criativo (sem colisao).'
  });

  commands.register(['/walk', '/survival', '/sobrevivencia'], (args, ctx) => {
    setPlayerMode(ctx, 'normal', args.includes('--silent'));
  }, {
    description: 'Ativa modo sobrevivencia com gravidade e colisao.'
  });

  commands.register(['/gamemode', '/gm'], (args, ctx) => {
    const modeArg = args[0]?.toLowerCase();
    if (!modeArg) {
      const current = ctx.player?.getMode() === 'normal' ? 'survival' : 'creative';
      ctx.emitToMain('chat:message', { text: `Modo atual: ${current}. Use /gamemode <survival|creative|0|1>.` });
      return;
    }
    if (['0', 's', 'survival', 'sobrevivencia', 'walk', 'normal'].includes(modeArg)) {
      setPlayerMode(ctx, 'normal');
    } else if (['1', 'c', 'creative', 'criativo', 'fly', 'debug'].includes(modeArg)) {
      setPlayerMode(ctx, 'debug');
    } else {
      ctx.emitToMain('chat:message', { text: 'Modo invalido. Use: /gamemode <survival|creative|0|1>.' });
    }
  }, {
    usage: '<survival|creative|0|1>',
    description: 'Alterna entre modo sobrevivencia e modo criativo.'
  });

  // `/shaders on|off` liga o conjunto; `/shaders <preset>` escolhe quanto custa.
  commands.register('/shaders', (args, ctx) => {
    const silent = args.includes('--silent');
    const arg = args[0]?.toLowerCase();
    if (arg === 'on' || arg === 'off' || arg === undefined) {
      const enabled = arg === 'on';
      ctx.setShadersEnabled(enabled);
      if (!silent) ctx.emitToMain('chat:message', { text: `Shaders: ${enabled ? 'ativados' : 'desativados'}.` });
      return;
    }
    if (arg === 'low' || arg === 'medium' || arg === 'high' || arg === 'ultra') {
      ctx.setShaderQuality(arg);
      ctx.setShadersEnabled(true);
      if (!silent) ctx.emitToMain('chat:message', { text: `Shaders: preset ${arg}.` });
      return;
    }
    ctx.setShadersEnabled(false);
    if (!silent) ctx.emitToMain('chat:message', { text: 'Shaders: desativados.' });
  }, {
    usage: '[on|off|low|medium|high|ultra]',
    description: 'Alterna shaders ou seleciona preset de qualidade.'
  });

  commands.register(['/resolution', '/resolucao'], (args, ctx) => {
    const post = ctx.postProcessor;
    const say = (text: string) => {
      if (!args.includes('--silent')) ctx.emitToMain('chat:message', { text });
    };
    if (args[0] === 'auto') {
      const min = Number.parseFloat(args[1]);
      post.dynamicResolution = new DynamicResolution(Number.isFinite(min) ? { minScale: min } : {});
      say(`Resolucao: automatica, minimo ${Math.round(post.dynamicResolution.minScale * 100)}%.`);
      return;
    }
    const scale = args[0] === 'off' ? 1 : Number.parseFloat(args[0]);
    if (Number.isFinite(scale)) {
      post.dynamicResolution = null;
      post.renderScale = Math.min(1, Math.max(0.25, scale));
    }
    say(`Resolucao: ${Math.round(post.renderScale * 100)}%${post.dynamicResolution ? ' (automatica)' : ''}.`);
  }, {
    usage: '[auto [minimo]|off|0.25-1]',
    description: 'Resolucao interna: automatica pelo tempo de GPU, cheia ou fixa.'
  });

  commands.register(['/tonemap'], (args, ctx) => {
    const curve = args[0]?.toLowerCase();
    if (curve === 'aces' || curve === 'agx' || curve === 'hable' || curve === 'reinhard') {
      ctx.cinematicPass.setTonemap(curve);
    }
  }, {
    usage: '<aces|agx|hable|reinhard>',
    description: 'Define a curva de tonemapping.'
  });

  // Granulado de filme: desligado por padrao, `/grain 0.015` e um acabamento discreto.
  // Balanco de branco global: -1 frio, 0 neutro, 1 quente. Atinge a cena toda,
  // inclusive as sombras, ao contrario da cor do sol (que e luz direta).
  // Sombras direcionais: `/shadows off`, `/shadows on`, ou `/shadows 4096` para a resolucao.
  commands.register('/shadows', (args, ctx) => {
    const arg = args[0]?.toLowerCase();
    if (arg === 'off') {
      ctx.world.setShadows(false);
      return;
    }
    if (arg === 'on' || arg === undefined) {
      ctx.world.setShadows(true);
      return;
    }
    const res = parseInt(arg, 10);
    if (!isNaN(res)) ctx.world.setShadows(true, { resolution: res });
  }, {
    usage: '[on|off|<resolucao>]',
    description: 'Liga/desliga sombras direcionais ou ajusta resolucao do shadow map.'
  });

  // Passo de quantizacao da direcao da luz, em graus. 0 = segue o sol continuamente (default).
  commands.register('/shadowstep', (args, ctx) => {
    const val = parseFloat(args[0]);
    if (!isNaN(val)) ctx.world.setShadows(true, { angleStepDegrees: val });
  }, {
    usage: '<graus>',
    description: 'Define passo de quantizacao angular da sombra.'
  });

  // Quantizacao da posicao da camera de sombra na grade de texels (default off).
  commands.register('/shadowsnap', (args, ctx) => {
    const val = args[0]?.toLowerCase();
    ctx.world.setShadows(true, { snapToTexel: val === 'on' || val === '1' || val === 'true' });
  }, {
    usage: '<on|off>',
    description: 'Ativa/desativa snap da camera de sombra na grade de texels.'
  });

  // Largura da penumbra. 0 = sombra dura, 0.06 = default, 0.2 = bem difusa.
  commands.register('/shadowsoft', (args, ctx) => {
    const val = parseFloat(args[0]);
    if (!isNaN(val)) ctx.world.setShadows(true, { softness: val });
  }, {
    usage: '<valor>',
    description: 'Define a suavizacao (penumbra) das sombras.'
  });

  commands.register(['/temperature', '/temp'], (args, ctx) => {
    const val = parseFloat(args[0]);
    if (!isNaN(val)) ctx.cinematicPass.setTemperature(val);
  }, {
    usage: '<-1..1>',
    description: 'Ajusta o balanco de temperatura de cor global.'
  });

  commands.register('/grain', (args, ctx) => {
    const arg = args[0]?.toLowerCase();
    if (arg === 'off' || arg === undefined) {
      ctx.cinematicPass.setGrain(0);
      return;
    }
    if (arg === 'on') {
      ctx.cinematicPass.setGrain(0.015);
      return;
    }
    const val = parseFloat(arg);
    if (!isNaN(val)) ctx.cinematicPass.setGrain(val);
  }, {
    usage: '[on|off|<intensidade>]',
    description: 'Controla o granulado de filme.'
  });

  commands.register('/exposure', (args, ctx) => {
    const day = parseFloat(args[0]);
    const night = parseFloat(args[1]);
    if (!isNaN(day)) ctx.cinematicPass.setExposure(day, isNaN(night) ? undefined : night);
  }, {
    usage: '<dia> [noite]',
    description: 'Define a exposicao de camera para dia e noite.'
  });

  commands.register('/ssao', (args, ctx) => {
    const arg = args[0]?.toLowerCase();
    if (arg === 'off') ctx.shaders.ssao.enabled = false;
    else if (arg === 'on' || arg === undefined) ctx.shaders.ssao.enabled = true;
    else {
      const val = parseFloat(arg);
      if (!isNaN(val)) {
        ctx.shaders.ssao.setIntensity(val);
        ctx.shaders.ssao.enabled = val > 0;
      }
    }
  }, {
    usage: '[on|off|<intensidade>]',
    description: 'Controla oclusao de ambiente em espaco de tela (SSAO).'
  });

  commands.register(['/godrays', '/volumetric'], (args, ctx) => {
    const arg = args[0]?.toLowerCase();
    if (arg === 'off') ctx.shaders.volumetric.enabled = false;
    else if (arg === 'on' || arg === undefined) ctx.shaders.volumetric.enabled = true;
    else {
      const val = parseFloat(arg);
      if (!isNaN(val)) {
        ctx.shaders.volumetric.setShaftStrength(val);
        ctx.shaders.volumetric.enabled = val > 0;
      }
    }
  }, {
    usage: '[on|off|<forca>]',
    description: 'Controla raios volumetricos de luz.'
  });

  commands.register(['/postfx', '/cinematic'], (args, ctx) => {
    if (args.length === 0) {
      ctx.cinematicPass.enabled = !ctx.cinematicPass.enabled;
    } else {
      ctx.cinematicPass.enabled = args[0].toLowerCase() === 'on';
    }
  }, {
    usage: '[on|off]',
    description: 'Alterna o passe de pos-processamento cinematico.'
  });

  commands.register('/bloom', (args, ctx) => {
    if (args.length === 0) return;
    const val = parseFloat(args[0]);
    if (!isNaN(val)) {
      ctx.cinematicPass.setBloom(val);
      ctx.cinematicPass.enabled = true;
    } else if (args[0].toLowerCase() === 'off') {
      ctx.cinematicPass.setBloom(0.0);
    } else if (args[0].toLowerCase() === 'on') {
      ctx.cinematicPass.setBloom(0.085);
      ctx.shaders.bloom.enabled = true;
    }
  }, {
    usage: '<on|off|valor>',
    description: 'Controla a intensidade do bloom.'
  });

  commands.register('/vignette', (args, ctx) => {
    if (args.length === 0) return;
    const val = parseFloat(args[0]);
    if (!isNaN(val)) {
      ctx.cinematicPass.setVignette(val);
    } else if (args[0].toLowerCase() === 'off') {
      ctx.cinematicPass.setVignette(0.0);
    } else if (args[0].toLowerCase() === 'on') {
      ctx.cinematicPass.setVignette(0.26);
    }
  }, {
    usage: '<on|off|valor>',
    description: 'Controla a intensidade da vinheta.'
  });

  /**
   * Estado do brickmap: quanto do atlas esta em uso.
   *
   * O sintoma de atlas cheio -- manchas de pedra uniforme no lugar de terreno -- e dificil
   * de distinguir de um problema de geracao so olhando. `allocFailures` diferente de zero
   * responde isso em um comando.
   */
  commands.register('/brickmap', (_args, { world }) => {
    const st = world.brickMapStats();
    if (!st) {
      console.warn('[brickmap] o mundo nao esta no caminho de raymarch');
      return;
    }
    const pct = (a: number, b: number) => b > 0 ? `${((100 * a) / b).toFixed(1)}%` : 'n/a';
    console.warn(
      `[brickmap] slots ${st.slotsUsed}/${st.totalSlots} (${pct(st.slotsUsed, st.totalSlots)}), ` +
      `pico ${st.peakSlotsUsed}, falhas ${st.allocFailures} | ` +
      `luzes ${st.activeLights} | ` +
      `VRAM ${(st.gpuBytes / 1048576).toFixed(0)} MB`
    );
  }, {
    description: 'Exibe estatisticas de uso do atlas BrickMap no console.'
  });

  commands.register('/wireframe', (args, { world }) => {
    world.toggleWireframe(args[0] === 'on' ? true : args[0] === 'off' ? false : undefined);
  }, {
    usage: '[on|off]',
    description: 'Alterna exibicao em wireframe.'
  });

  commands.register(['/bobbing', '/balanco'], (args, { player }) => {
    if (!player) return;
    player.viewBobbing = args[0] === 'on' ? true : args[0] === 'off' ? false : !player.viewBobbing;
  }, {
    usage: '[on|off]',
    description: 'Alterna o balanco de camera ao caminhar.'
  });

  commands.register('/tp', (args, ctx) => {
    const { player } = ctx;
    if (!player) return;
    if (args.length >= 3) {
      const x = parseFloat(args[0]);
      const y = parseFloat(args[1]);
      const z = parseFloat(args[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        ctx.emitToMain('chat:message', { text: 'Uso: /tp <x> <y> <z> [yaw] [pitch]' });
        return;
      }
      player.teleport(
        x, y, z,
        args[3] !== undefined ? parseFloat(args[3]) : undefined,
        args[4] !== undefined ? parseFloat(args[4]) : undefined
      );
      ctx.emitToMain('chat:message', { text: `Teleportado para ${x}, ${y}, ${z}.` });
    } else {
      ctx.emitToMain('chat:message', { text: 'Uso: /tp <x> <y> <z> [yaw] [pitch]' });
    }
  }, {
    usage: '<x> <y> <z> [yaw] [pitch]',
    description: 'Teleporta o jogador para coordenadas especificas.'
  });

  commands.register('/spawn', (args, ctx) => {
    ctx.teleportToSpawn();
    if (!args.includes('--silent')) {
      ctx.emitToMain('chat:message', { text: 'Teleportado para o spawn.' });
    }
  }, {
    description: 'Teleporta o jogador para o ponto inicial.'
  });

  commands.register('/regen', (args, ctx) => {
    ctx.started = true;
    const worldType = args[0];
    ctx.world.reset(worldType ? { worldType } : undefined);
    ctx.teleportToSpawn();
  }, {
    usage: '[tipo]',
    description: 'Regenera o mundo atual ou carrega outro tipo de mundo.'
  });

  commands.register('/set', (args, { world, player }) => {
    if (args[0] === 'chunk' && args[1] === 'height' && args[2]) {
      const h = parseInt(args[2]);
      world.setChunkHeight(h);
      world.reset();
      player?.teleport(0, Math.max(40, h + 5), 0);
    } else if (args[0] === 'render' && args[1] === 'distance' && args[2]) {
      world.setRenderDistance(parseInt(args[2]));
    } else if (args[0] === 'player' && args[1] === 'gravity' && args[2]) {
      player?.setGravity(parseFloat(args[2]));
    }
  }, {
    usage: '<chunk height N | render distance N | player gravity N>',
    description: 'Ajusta parametros de chunk, distancia de visao ou gravidade.'
  });

  commands.register('/fluid', (args, ctx) => {
    const sub = args[0]?.toLowerCase();
    if (sub === 'off') {
      ctx.world.fluidMode = 'none';
      ctx.world.fluidCA.enabled = false;
      ctx.emitToMain('chat:message', { text: '💧 Simulação de fluidos desativada.' });
    } else if (sub === 'ca' || sub === 'on') {
      ctx.world.fluidMode = 'cellular_automata';
      ctx.world.fluidCA.enabled = true;
      ctx.emitToMain('chat:message', { text: '💧 Simulação de fluidos ativa: Autômato Celular (CA).' });
    } else if (sub === 'scalar') {
      ctx.world.fluidMode = 'scalar';
      ctx.world.fluidCA.enabled = false;
      ctx.emitToMain('chat:message', { text: '💧 Simulação de fluidos ativa: Escalar (Minecraft clássico).' });
    } else if (sub === 'volume') {
      if (!ctx.world.volumeFluids) {
        ctx.emitToMain('chat:message', { text: '💧 Este mundo não tem o worker de fluido por volume.' });
        return;
      }
      ctx.world.fluidMode = 'volume';
      ctx.world.fluidCA.enabled = false;
      ctx.emitToMain('chat:message', { text: '💧 Simulação de fluidos ativa: volume conservado.' });
    } else if (sub === 'clear') {
      ctx.world.fluidCA.clear();
      ctx.emitToMain('chat:message', { text: '💧 Fluidos ativos limpos/adormecidos.' });
    } else if (sub === 'wake') {
      const r = args[1] ? parseFloat(args[1]) : 16;
      if (ctx.world.fluidMode === 'volume') {
        const { x, y, z } = ctx.camera.position;
        ctx.world.volumeFluids?.wakeRadius(Math.floor(x), Math.floor(y), Math.floor(z), r * ctx.voxelsPerBlock);
        ctx.emitToMain('chat:message', { text: `💧 Fluidos acordados em raio de ${r}b!` });
        return;
      }
      ctx.world.fluidCA.wakeRadius(
        Math.floor(ctx.camera.position.x),
        Math.floor(ctx.camera.position.y),
        Math.floor(ctx.camera.position.z),
        r * ctx.voxelsPerBlock
      );
      ctx.emitToMain('chat:message', {
        text: `💧 Fluidos acordados em raio de ${r}b! Células ativas: ${ctx.world.fluidCA.activeCount}`
      });
    } else if (ctx.world.fluidMode === 'volume') {
      const { activeBricks, bricks, rushingCells, stepMs } = ctx.world.volumeFluids!.stats;
      ctx.emitToMain('chat:message', {
        text: `💧 Fluidos: modo=volume | bricks em movimento=${activeBricks} de ${bricks} | voxels correndo=${rushingCells} | passo=${stepMs.toFixed(1)} ms`
      });
    } else {
      ctx.emitToMain('chat:message', {
        text: `💧 Fluidos: modo=${ctx.world.fluidMode} | células ativas=${ctx.world.fluidCA.activeCount}`
      });
    }
  }, {
    usage: '[on|off|ca|scalar|volume|clear|wake [raio]]',
    description: 'Controla a simulacao de fluidos.'
  });
}

