import type { StructureDef } from './kit';
import { castle, ruinedTower, ruinedWall } from './castle';
import { abbey, cabinDef, cottageDef, farm, gazebo, market, pagoda, stoneCircle, teaHouse, torii, treeHouse, village, well, windmill, witch } from './temperate';
import { boma, camp, granary, kasbah, lookout, pueblo, pyramid, skeleton, stoneArch, sunkenRuins, totems } from './dry';
import { icePalace, idol, igloo, longhouse, longship, mine, observatory, shipwreck, snowCabin, stilts, swampWitch, watchtower } from './wild';
import { brokenColumn, cairn, dig, field, graves, lampPost, lavenderRows, mudHut, paintedPole, runeStone, skullPole, stoneLamp, stumps, torch } from './traces';

export type { StructureDef } from './kit';

/**
 * Que lugar uma construcao procura no terreno:
 * `flat` o mais plano, `peak` o alto do morro, `slope` a encosta, de frente para baixo, `trail` a beira de uma
 * trilha, `gate` em cima do caminho, `hidden` longe das trilhas, `shore` a margem de um lago, `water` dentro dele.
 */
export type Seat = 'flat' | 'peak' | 'slope' | 'trail' | 'gate' | 'hidden' | 'shore' | 'water';

export interface Member {
  def: StructureDef;
  seat: Seat;
  /** Distancia ao coracao do lugar, em metros. */
  near: readonly [number, number];
  /** Quantas; uma se nao disser. */
  n?: number;
  /** Olha para o coracao do lugar em vez de olhar para onde o terreno pede. */
  inward?: boolean;
  /** Sem caminho ate ela: abandonada, ou de quem nao quer visita. */
  lost?: boolean;
}

/** Um lugar com historia: o que esta no meio, quem mora ou morreu em volta, e os marcos dos caminhos que os ligam. */
export interface Place {
  heart: StructureDef;
  seat: Seat;
  title: string;
  story: string;
  members: readonly Member[];
  marks: StructureDef;
  every: number;
}

/** O que se constroi num bioma: `places`, um a cada 130 m; `lone`, coisas isoladas no caminho entre eles. */
interface Plot { places: readonly Place[]; lone: readonly { def: StructureDef; seat: Seat }[] }

const lone = (seat: Seat, ...defs: StructureDef[]) => defs.map((def) => ({ def, seat }));

const TOWN: Place = {
  heart: village, seat: 'trail', title: 'Vila da torre caída',
  story: 'A torre do morro caiu, e o povo desceu com as pedras dela para calçar a praça. As casas cresceram em volta do poço.',
  members: [
    { def: cottageDef, seat: 'flat', near: [10, 15], n: 5, inward: true }, { def: ruinedTower, seat: 'peak', near: [22, 37], lost: true },
    { def: market, seat: 'trail', near: [12, 22] }, { def: windmill, seat: 'peak', near: [18, 36] }, { def: field, seat: 'flat', near: [18, 32] }
  ],
  marks: lampPost, every: 8
};
const FARM: Place = {
  heart: farm, seat: 'flat', title: 'Fazenda do vento',
  story: 'Uma família planta aqui há gerações. O trigo sobe até o moinho, no ponto mais alto, e desce em farinha para a feira.',
  members: [
    { def: field, seat: 'flat', near: [14, 25], n: 3 }, { def: cottageDef, seat: 'flat', near: [14, 22], inward: true }, { def: windmill, seat: 'peak', near: [18, 36] },
    { def: well, seat: 'flat', near: [11, 18] }, { def: market, seat: 'trail', near: [22, 36] }
  ],
  marks: lampPost, every: 13
};

const COMMON: Plot = { places: [TOWN, FARM], lone: lone('trail', cottageDef, ruinedTower, well, ruinedWall) };

/** Os lugares de cada bioma, pelo `id` dele. Bioma sem lista usa a comum. */
const BY_BIOME: Record<string, Plot> = {
  garden: { places: [TOWN], lone: [...lone('shore', gazebo), ...lone('trail', cottageDef, well), ...lone('peak', ruinedTower)] },
  forest: {
    places: [{
      heart: treeHouse, seat: 'hidden', title: 'A última árvore',
      story: 'O lenhador abriu clareiras até chegar nesta árvore. A bruxa fez um trato: ele largou o machado, e ela o deixou morar lá em cima.',
      members: [
        { def: cabinDef, seat: 'trail', near: [17, 32] }, { def: stumps, seat: 'flat', near: [15, 32], n: 3 }, { def: witch, seat: 'hidden', near: [22, 37], lost: true },
        { def: stoneCircle, seat: 'peak', near: [18, 36] }
      ],
      marks: skullPole, every: 12
    }],
    lone: [...lone('trail', cabinDef, ruinedWall), ...lone('peak', stoneCircle), ...lone('hidden', witch)]
  },
  meadow: { places: [FARM], lone: [...lone('peak', windmill), ...lone('trail', cottageDef, market, well)] },
  rocky: {
    places: [{
      heart: castle, seat: 'peak', title: 'O castelo da mina',
      story: 'O cristal da encosta pagou estas muralhas. A torre de vigia guardava a estrada da mina, até o primeiro desmoronamento.',
      members: [
        { def: mine, seat: 'slope', near: [24, 37] }, { def: watchtower, seat: 'peak', near: [24, 37], inward: true }, { def: ruinedTower, seat: 'peak', near: [25, 37], lost: true },
        { def: graves, seat: 'flat', near: [22, 35] }, { def: ruinedWall, seat: 'slope', near: [22, 36], lost: true }
      ],
      marks: cairn, every: 9
    }, {
      heart: observatory, seat: 'peak', title: 'O observatório do ermitão',
      story: 'Um ermitão subiu a serra para ler o céu. Copiou as pedras antigas do círculo, e hoje a luneta aponta para onde elas apontavam.',
      members: [
        { def: stoneCircle, seat: 'peak', near: [18, 36] }, { def: mine, seat: 'slope', near: [18, 37] }, { def: ruinedTower, seat: 'peak', near: [18, 36], lost: true },
        { def: ruinedWall, seat: 'slope', near: [14, 30], lost: true }
      ],
      marks: cairn, every: 8
    }],
    lone: [...lone('slope', mine), ...lone('peak', watchtower, ruinedTower, stoneCircle)]
  },
  savanna: {
    places: [{
      heart: boma, seat: 'flat', title: 'A aldeia do gigante',
      story: 'O bicho cujos ossos estão no capim alimentou a aldeia por um inverno inteiro. Os totens contam a caçada, e do mirante ainda procuram outro.',
      members: [
        { def: mudHut, seat: 'flat', near: [8.5, 11], n: 6, inward: true }, { def: granary, seat: 'flat', near: [13, 20], n: 2 }, { def: lookout, seat: 'peak', near: [15, 32] },
        { def: totems, seat: 'trail', near: [16, 30], inward: true }, { def: skeleton, seat: 'hidden', near: [22, 37], lost: true }
      ],
      marks: paintedPole, every: 9
    }],
    lone: [...lone('flat', granary), ...lone('peak', lookout), ...lone('trail', totems), ...lone('hidden', skeleton)]
  },
  desert: {
    places: [{
      heart: pyramid, seat: 'flat', title: 'A pirâmide soterrada',
      story: 'A avenida de colunas levava os reis até a pirâmide, e a areia cobriu quase tudo. O acampamento é de quem voltou para desenterrar.',
      members: [
        { def: sunkenRuins, seat: 'flat', near: [22, 32], inward: true }, { def: dig, seat: 'flat', near: [20, 34], n: 2 }, { def: camp, seat: 'shore', near: [21, 37] },
        { def: kasbah, seat: 'shore', near: [24, 38], lost: true }
      ],
      marks: brokenColumn, every: 5
    }],
    lone: [...lone('shore', camp, kasbah), ...lone('flat', sunkenRuins), ...lone('hidden', skeleton)]
  },
  swamp: {
    places: [{
      heart: stilts, seat: 'water', title: 'A vila que afundou',
      story: 'A água subiu e a vila subiu junto, sobre estacas. O barco que traria ajuda encalhou, e dizem que o ídolo só fechou os olhos quando a bruxa chegou.',
      members: [
        { def: shipwreck, seat: 'water', near: [15, 34], lost: true }, { def: idol, seat: 'water', near: [18, 35] }, { def: swampWitch, seat: 'water', near: [18, 37] },
        { def: graves, seat: 'flat', near: [16, 32] }
      ],
      marks: skullPole, every: 8
    }],
    lone: lone('water', swampWitch, idol, shipwreck)
  },
  snow: {
    places: [{
      heart: icePalace, seat: 'peak', title: 'O inverno que não acabou',
      story: 'Os navegantes chegaram no verão. O lago congelou em volta do navio numa noite, e na manhã seguinte o palácio já estava no morro.',
      members: [
        { def: longship, seat: 'water', near: [18, 38], lost: true }, { def: longhouse, seat: 'flat', near: [18, 34], inward: true }, { def: igloo, seat: 'flat', near: [16, 34], n: 3 },
        { def: graves, seat: 'flat', near: [18, 36] }
      ],
      marks: runeStone, every: 9
    }],
    lone: [...lone('water', longship), ...lone('flat', igloo, longhouse), ...lone('trail', snowCabin)]
  },
  canyon: {
    places: [{
      heart: pueblo, seat: 'slope', title: 'O povo da parede',
      story: 'Cavaram as casas na parede para fugir do sol e a mina para achar água. Acharam cristal. O arco é a porta por onde os antigos chegaram.',
      members: [
        { def: mine, seat: 'slope', near: [18, 37] }, { def: stoneArch, seat: 'gate', near: [18, 36] }, { def: totems, seat: 'flat', near: [14, 28], inward: true },
        { def: kasbah, seat: 'flat', near: [18, 34] }
      ],
      marks: torch, every: 9
    }],
    lone: [...lone('gate', stoneArch), ...lone('slope', mine), ...lone('trail', totems, kasbah)]
  },
  lavender: {
    places: [{
      heart: abbey, seat: 'peak', title: 'A abadia dos canteiros',
      story: 'Os monges plantaram uma fileira de lavanda para cada irmão que se foi. O cemitério parou de crescer, e os canteiros não.',
      members: [
        { def: lavenderRows, seat: 'flat', near: [17, 32], n: 4 }, { def: graves, seat: 'flat', near: [15, 25] }, { def: windmill, seat: 'peak', near: [20, 37] },
        { def: cottageDef, seat: 'trail', near: [18, 35] }, { def: well, seat: 'flat', near: [14, 22] }
      ],
      marks: lampPost, every: 10
    }],
    lone: [...lone('peak', windmill, gazebo), ...lone('flat', lavenderRows), ...lone('trail', cottageDef, well)]
  },
  blossom: {
    places: [{
      heart: pagoda, seat: 'peak', title: 'O caminho das cerejeiras',
      story: 'Cada portal foi erguido por um peregrino que terminou a subida. Quem chega ao pagode toma chá na beira da água antes de voltar.',
      members: [
        { def: torii, seat: 'gate', near: [14, 36], n: 3 }, { def: teaHouse, seat: 'shore', near: [16, 37] }, { def: gazebo, seat: 'peak', near: [18, 36] },
        { def: graves, seat: 'hidden', near: [18, 34] }
      ],
      marks: stoneLamp, every: 6
    }],
    lone: [...lone('gate', torii), ...lone('shore', teaHouse, gazebo)]
  }
};

export const plotOf = (biome: string): Plot => BY_BIOME[biome] ?? COMMON;

/** As construcoes que aparecem num bioma: `large` sao os coracoes dos lugares. */
export function architectureOf(biome: string): { large: StructureDef[]; small: StructureDef[] } {
  const { places, lone } = plotOf(biome), large = [...new Set(places.map((p) => p.heart))];
  return { large, small: [...new Set([...places.flatMap((p) => p.members.map((m) => m.def)), ...lone.map((l) => l.def)])] };
}

export const STRUCTURES: readonly StructureDef[] = [...new Set(['', ...Object.keys(BY_BIOME)].map(architectureOf).flatMap((a) => [...a.large, ...a.small]))];

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function findStructure(text: string): StructureDef | null {
  const wanted = plain(text);
  return wanted ? STRUCTURES.find((d) => d.id === wanted || plain(d.name) === wanted || d.aliases.includes(wanted)) ?? null : null;
}
