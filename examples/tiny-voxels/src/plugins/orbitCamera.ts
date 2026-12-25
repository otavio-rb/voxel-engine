import { Vector3 } from 'three';
import { type EngineContext, type EnginePlugin, raycastVoxel } from '@voxel/engine/worker';
import { RAYMARCH_DEBUG_STEPS } from '../config';
import { findSpawn } from '../content/world/spawn';

export class OrbitCameraPlugin implements EnginePlugin {
  public readonly name = 'tiny-camera';

  private rayOrigin = new Vector3();
  private rayDirection = new Vector3();
  private statsTimer = 0;

  public setup(ctx: EngineContext): void {
    const { player, interaction } = ctx;
    if (!player || !interaction) return;
    const s = ctx.voxelsPerBlock;

    /**
     * 1. ATIVAR GRAVIDADE E FÍSICA REAL
     * O modo 'normal' ativa simulação de gravidade, pulo, atrito e colisão com o mundo.
     */
    player.setMode('normal');

    // Imagem clara e quente: a curva padrao da engine e a do mundo de blocos, mais contrastada.
    ctx.cinematicPass.setExposure(1.75, 2.1);
    ctx.cinematicPass.setContrast(0.98);
    ctx.cinematicPass.setTemperature(0.12);
    // Sol de meio da manha: luz de lado, sombra comprida.
    ctx.executeCommand('/time', ['0.85', '--silent']);

    /**
     * 2. TAMANHO DO PERSONAGEM & STEP ASSIST NATIVO DA ENGINE
     * Tamanho de gente, em metros: as portas, escadas e tuneis do mundo sao feitos para ele.
     * Passo e pulo ficam nos valores da engine, os mesmos do jogo de blocos.
     * - Step-assist: sobe degraus de até 0,4 m automaticamente, e desce colado ao chao.
     */
    player.setDimensions({
      width: 0.5 * s,
      height: 1.8 * s,
      eyeHeight: 1.62 * s
    });
    player.stepHeight = Math.round(0.4 * s);
    player.body.followGround = true;
    player.flySpeed = 0.35 * s;

    // Nasce na margem de um lago, em chao livre, olhando para a agua.
    Object.assign(ctx.spawnPoint, findSpawn(ctx.world.params.seed, s));
    ctx.teleportToSpawn();

    /**
     * 3. ALTERNADOR DE GRAVIDADE / VOO LIVRE (Tecla F ou Botão no HUD)
     */
    const toggleGravity = () => {
      const isFlying = player.getMode() === 'debug';
      const newMode = isFlying ? 'normal' : 'debug';
      player.setMode(newMode);
      const hasGravity = newMode === 'normal';
      ctx.emitToMain('player:mode', { mode: newMode });
      ctx.emitToMain('tiny:notice', {
        text: hasGravity ? 'Modo sobrevivência ativado.' : 'Modo criativo (voo) ativado.'
      });
    };

    // Visualizacao de custo do raymarch, alternavel em tempo de execucao.
    ctx.world.raymarchDebugSteps = RAYMARCH_DEBUG_STEPS;
    const toggleDebug = () => {
      ctx.world.raymarchDebugSteps = !ctx.world.raymarchDebugSteps;
      ctx.emitToMain('tiny:notice', {
        text: `Passos do raio: ${ctx.world.raymarchDebugSteps ? 'visíveis (verde barato, vermelho caro)' : 'ocultos'}.`
      });
    };
    ctx.commands.register('/ddasteps', toggleDebug, { description: 'Mostra quantos passos cada raio da tela deu.' });

    ctx.on<string>('keydown', (key) => {
      const k = key.toLowerCase();
      if (k === 'f') toggleGravity();
      if (k === 'g') toggleDebug();
      if (k === 'v') {
        player.viewBobbing = !player.viewBobbing;
        ctx.emitToMain('tiny:notice', { text: `Balanço de passo ${player.viewBobbing ? 'ligado' : 'desligado'}.` });
      }
    });

    // Envia ao painel F3 o que esta na mira, com frequência de 10 Hz
    ctx.on('fixedUpdate', ({ deltaMs }: { deltaMs: number }) => {
      this.statsTimer += deltaMs;
      if (this.statsTimer < 100) return;
      this.statsTimer = 0;

      ctx.camera.getWorldPosition(this.rayOrigin);
      ctx.camera.getWorldDirection(this.rayDirection);

      const hit = raycastVoxel(ctx.world, this.rayOrigin, this.rayDirection, interaction.reach);
      ctx.emitToMain('tiny:stats_update', {
        target: hit?.hit ? hit.blockType : null,
        meters: hit?.hit ? hit.distance / s : 0
      });
    });
  }
}
