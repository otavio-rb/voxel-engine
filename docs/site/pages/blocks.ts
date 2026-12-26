import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

export const BLOCK_PAGES: ModulePage[] = [
  {
    id: 'block-surface',
    lead: t('Os campos do bloco que mudam a aparência: a cor, o tipo de superfície e a luz que ele solta ou barra.', 'The block fields that change how it looks: colour, surface type and the light it gives off or blocks.'),
    demo: {
      visual: 'webgl',
      hint: t('O mesmo cubo em seis superfícies. A linha da frente solta luz. Mova o sol.', 'The same cube in six surfaces. The front row gives off light. Move the sun.'),
      code: code(`
const superficies = ['default', 'stone', 'foliage', 'magma', 'water', 'lava'];
const cor = 0x8f9a86;

superficies.forEach((surfaceType, i) => {
  blockRegistry.register({ id: 60 + i, name: surfaceType, color: cor, surfaceType });
});
// «A mesma cor, com luz própria.|The same colour, with its own light.»
[2, 6, 14].forEach((luminance, i) => {
  blockRegistry.register({ id: 70 + i, name: 'luz' + luminance, color: 0xffc060, luminance });
});

const cena = voxelScene({
  size: 32,
  terrain: true,   // «o material de terreno da engine|the engine terrain material»
  sky: false,
  target: [16, 2, 13],
  distance: 30,
  fill: (ctx) => {
    for (let x = 2; x < 30; x++)
      for (let z = 4; z < 23; z++) ctx.setBlock(x, 0, z, BLOCKS.snow);

    const cubo = (x0, z0, id) => {
      for (let x = 0; x < 3; x++) for (let y = 1; y < 4; y++) for (let z = 0; z < 3; z++)
        ctx.setBlock(x0 + x, y, z0 + z, id);
    };
    superficies.forEach((_, i) => cubo(3 + i * 4.6 | 0, 8, 60 + i));
    [0, 1, 2].forEach((i) => cubo(6 + i * 8, 16, 70 + i));
  }
});
cena.controls.autoRotate = false;

slider('«Altura do sol|Sun height»', { min: 0.1, max: 1.5, value: 0.7 }, (a) => {
  cena.terrain.uSunDirection.value.set(Math.cos(a), Math.sin(a), 0.4).normalize();
});
slider('«Luz do dia|Daylight»', { min: 0, max: 1, value: 1 }, (v) => {
  cena.terrain.uDaylight.value = v;
});`)
    },
    when: t('Ao registrar um bloco no [blockRegistry](block-registry). Para mudar a forma, veja [Formas próprias](custom-shapes).', 'When registering a block in [blockRegistry](block-registry). To change the shape, see [Custom shapes](custom-shapes).'),
    sections: [
      api('Campos', 'Fields', [
        e('color', 'number', '!', 'Cor em hexadecimal, como `0x8a8d93`. Cada voxel ganha uma variação leve, que a opção `voxelGrain` do [mundo](world-options) controla.', 'Hexadecimal colour, such as `0x8a8d93`. Each voxel gets a slight variation, controlled by the `voxelGrain` option of the [world](world-options).'),
        e('surfaceType', 'string', "'default'", 'Como a luz bate no bloco. Ver a tabela abaixo.', 'How light hits the block. See the table below.'),
        e('luminance', 'number', '0', 'Luz que o bloco solta, de 0 a 15. Ela perde 1 a cada voxel percorrido.', 'Light the block gives off, from 0 to 15. It loses 1 for each voxel travelled.'),
        e('lightOpacity', 'number', '15 / 2 / 1', 'Luz perdida ao atravessar o bloco. O padrão é 15 em bloco opaco, 2 em fluido e 1 nos outros.', 'Light lost when crossing the block. The default is 15 for opaque blocks, 2 for fluids and 1 for the rest.'),
        e('roughness', 'number', '', 'O campo existe, mas ainda não muda a imagem. A aspereza vem de `surfaceType`.', 'The field exists, but does not change the image yet. Roughness comes from `surfaceType`.')
      ]),
      table('Tipos de superfície', 'Surface types', [t('Valor', 'Value'), t('Como fica', 'How it looks')], [
        [t('`default`'), t('Fosco', 'Matte')],
        [t('`stone`'), t('Um pouco de brilho do sol', 'A little shine from the sun')],
        [t('`foliage`'), t('Sem brilho, e a luz atravessa quando o sol está atrás', 'No shine, and light passes through when the sun is behind it')],
        [t('`magma`'), t('Aceso, com o calor pulsando', 'Lit, with pulsing heat')],
        [t('`water`, `lava`'), t('O padrão dos fluidos. As ondas e a transparência só aparecem em blocos com `fluid: true`', 'The default for fluids. Waves and transparency only show on blocks with `fluid: true`')]
      ]),
      {
        title: t('Cor como dado', 'Colour as data'),
        intro: t('Não há texturas. Para mostrar uma grandeza, como altitude ou temperatura, registre um bloco para cada faixa de valor e escolha o id ao gerar.', 'There are no textures. To show a quantity, such as altitude or temperature, register one block per value range and choose the id when generating.'),
        code: [{ text: code(`
for (let i = 0; i < 8; i++) {
  const cor = new Color().setHSL(0.6 - i * 0.075, 0.8, 0.5);
  blockRegistry.register({ id: 20 + i, name: 'faixa' + i, color: cor.getHex() });
}

// «Na geração: um valor de 0 a 1 vira um dos 8 blocos.|When generating: a value from 0 to 1 becomes one of the 8 blocks.»
ctx.setBlock(x, y, z, 20 + Math.min(7, Math.floor(valor * 8)));`).en }]
      }
    ],
    cautions: [
      t('**Luz só funciona em ids de 0 a 127.** Acima disso, `luminance` e `lightOpacity` podem ser trocados pelos de outro bloco. Reserve os ids baixos para o que emite ou barra luz.', '**Light only works for ids 0 to 127.** Above that, `luminance` and `lightOpacity` may be swapped with those of another block. Keep the low ids for what emits or blocks light.'),
      t('**`luminance` até 1 é uma fração.** O valor 1 vira 15, e o valor 2 fica 2.', '**`luminance` up to 1 is a fraction.** The value 1 becomes 15, and the value 2 stays 2.')
    ],
    related: ['block-registry', 'voxel-light', 'custom-shapes', 'digital-twin'],
    source: 'engine/world/terrainMaterials.ts'
  },
  {
    id: 'custom-shapes',
    lead: t('Um bloco que não é um cubo inteiro: flor, capim, escada, cerca. Você o monta com caixas menores que o voxel.', 'A block that is not a full cube: flower, grass, stairs, fence. You build it from boxes smaller than the voxel.'),
    demo: {
      hint: t('Uma escada e flores, feitas de caixas. Mude as medidas, de 0 a 1.', 'Stairs and flowers, made of boxes. Change the measures, from 0 to 1.'),
      code: code(`
blockRegistry.register({
  id: 50, name: '«escada|stairs»', color: 0x9a7348,
  meshType: 'microvoxel',
  solid: true,   // «sem isto, o jogador atravessa|without this, the player walks through»
  meshBuilder: ({ addBox }) => {
    const cor = [0.60, 0.45, 0.28];
    //     x0 y0   z0   x1 y1   z1
    addBox(0, 0,   0,   1, 0.5, 1,   ...cor);
    addBox(0, 0.5, 0,   1, 1,   0.5, ...cor);
  }
});

blockRegistry.register({
  id: 51, name: '«flor|flower»', color: 0xff6f91,
  meshType: 'microvoxel',
  meshBuilder: ({ wx, wz, addBox }) => {
    // «A posição muda um pouco em cada voxel.|The position shifts a little in each voxel.»
    const x = 0.35 + cellHash2(wx, wz, 1) * 0.25;
    const z = 0.35 + cellHash2(wx, wz, 2) * 0.25;
    addBox(x, 0, z, x + 0.08, 0.6, z + 0.08, 0.3, 0.6, 0.25);
    addBox(x - 0.1, 0.55, z - 0.1, x + 0.18, 0.75, z + 0.18, 1, 0.42, 0.55);
    addBox(x - 0.02, 0.7, z - 0.02, x + 0.1, 0.8, z + 0.1, 1, 0.85, 0.3);
  }
});

const canteiro = voxelObject(8, (ctx) => {
  for (let x = 0; x < 8; x++)
    for (let z = 0; z < 8; z++) {
      ctx.setBlock(x, 2, z, BLOCKS.grass);
      const alto = z < 4 ? 4 - z : 0;
      if (x > 1 && x < 6) {
        for (let y = 0; y < alto - 1; y++) ctx.setBlock(x, 3 + y, z, BLOCKS.wood);
        if (alto) ctx.setBlock(x, 2 + alto, z, 50);
      } else if ((x + z) % 2) ctx.setBlock(x, 3, z, 51);
    }
});

view3D({ distance: 13 }).add(canteiro);`)
    },
    when: t('Para detalhes pequenos e repetidos. Uma peça única, como uma estátua, fica melhor como [objeto Three.js](three-objects). Para um mundo todo mais detalhado, aumente os [voxels por bloco](units).', 'For small, repeated details. A single piece, such as a statue, works better as a [Three.js object](three-objects). For a whole world with more detail, raise the [voxels per block](units).'),
    runsIn: t('Chunk worker, onde a malha é feita. Registre o bloco também no engine worker, para a colisão e a mira.', 'Chunk worker, where the mesh is built. Register the block in the engine worker too, for collision and aiming.'),
    entry: "import { blockRegistry, type MicrovoxelBuilderContext } from '@voxel/engine/chunk-worker';",
    sections: [
      api('Campos do bloco', 'Block fields', [
        e('meshType', "'cube' | 'microvoxel' | 'cross'", "'cube'", '`microvoxel` e `cross` são iguais hoje: os dois chamam o `meshBuilder`. Sem ele, sai uma caixa pequena no centro.', '`microvoxel` and `cross` are the same today: both call `meshBuilder`. Without it, a small box appears in the centre.'),
        e('meshBuilder(ctx)', 'function', '', 'Chamada uma vez por voxel deste bloco, a cada malha.', 'Called once per voxel of this block, for each mesh.'),
        e('solid, opaque, transparent', 'boolean', 'false, false, true', 'O padrão muda nestes blocos: eles não barram o jogador nem a luz.', 'The defaults change for these blocks: they stop neither the player nor light.')
      ]),
      api('O que o meshBuilder recebe', 'What meshBuilder receives', [
        e('addBox(x0, y0, z0, x1, y1, z1, r, g, b, emissive?)', 'void', '', 'Acrescenta uma caixa. As medidas são de 0 a 1 dentro do voxel, e as cores também vão de 0 a 1.', 'Adds a box. Measures go from 0 to 1 inside the voxel, and colours also go from 0 to 1.'),
        e('wx, wy, wz', 'number', '', 'A posição do voxel no mundo. Use para variar a forma.', 'The voxel position in the world. Use it to vary the shape.'),
        e('getNeighbourBlock(x, y, z)', 'number', '', 'O bloco em uma posição do mundo, para uma cerca se ligar à vizinha, por exemplo.', 'The block at a world position, for a fence to join its neighbour, for example.'),
        e('skyLight, blkLight, emissive', 'number', '', 'A luz que chega ao voxel e a que ele emite, de 0 a 1.', 'The light reaching the voxel and the light it emits, from 0 to 1.')
      ])
    ],
    cautions: [
      t('**A colisão é sempre a do cubo inteiro.** Com `solid: true`, a escada acima barra como um bloco cheio. Quem sobe é o `stepHeight` do [corpo](kinematic-body).', '**Collision is always the full cube.** With `solid: true`, the stairs above block like a full block. What climbs is the `stepHeight` of the [body](kinematic-body).'),
      t('**Não funciona no raymarch.** Lá, todo voxel é um cubo.', '**It does not work in raymarch.** There, every voxel is a cube.'),
      t('**As caixas não se juntam.** Cada uma são 12 triângulos. Um campo de capim cheio pesa mais que o terreno embaixo dele.', '**Boxes are not merged.** Each one is 12 triangles. A field full of grass weighs more than the terrain under it.')
    ],
    related: ['block-registry', 'block-surface', 'chunk-geometry', 'three-objects'],
    source: 'engine/chunk/ChunkGeometry.ts'
  }
];
