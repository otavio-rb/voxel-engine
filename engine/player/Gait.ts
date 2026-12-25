/**
 * Como um personagem anda, em METROS e SEGUNDOS. Com `Player.setGait` ele troca a fisica por
 * ticks do mundo de blocos (`MOVEMENT`) por esta: 60 passos por segundo, velocidades diretas e uma
 * camera que acompanha a distancia andada. Feita para mundos de voxel pequeno.
 */
export interface Gait {
  /** Velocidades no chao, m/s. */
  walk: number;
  run: number;
  crouch: number;
  /** Constantes de tempo, em segundos, para ganhar velocidade, para parar e para mudar de rumo no ar. */
  start: number;
  stop: number;
  air: number;
  /** Altura do pulo, em metros, e gravidade, em m/s2 (na gravidade normal da dimensao). */
  jump: number;
  gravity: number;
  /** Nado, m/s. */
  swim: number;
  /** Voo livre, m/s. */
  fly: number;
  /** Comprimento de um passo, em metros: `step + stepPerSpeed * velocidade`. */
  step: number;
  stepPerSpeed: number;
  /** Quanto a cabeca sobe e desce e vai para os lados ao andar, em metros. Correndo, `runBob` vezes mais. */
  bobUp: number;
  bobSide: number;
  runBob: number;
  /** Quanto os olhos podem se afastar do corpo num degrau, em metros, e a rapidez da volta (1/s). */
  eyeLag: number;
  eyeEase: number;
  /** Campo de visao ao correr, vezes o normal. */
  runFov: number;
}

/** Quanto falta de um valor que se aproxima do alvo com constante `tau`, depois de `dt`. */
export const approach = (dt: number, tau: number): number => tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
