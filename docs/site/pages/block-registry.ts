import type { ModulePage } from '../types';

export const blockRegistry: ModulePage = {
  id: 'block-registry',
  lead: {
    pt: 'A tabela que diz o que cada voxel é. O mundo guarda só um número por posição, e o registro liga esse número a cor, colisão e luz.',
    en: 'The table that says what each voxel is. The world stores one number per position, and the registry ties that number to colour, collision and light.'
  },
  demo: {
    hint: { pt: 'Mude a cor e a luz do bloco. Arraste para girar.', en: 'Change the colour and the light of the block. Drag to rotate.' },
    code: {
      pt: `blockRegistry.register({
  id: 40,
  name: 'ametista',
  color: 0x9b6cf6,
  solid: true,
  opaque: true,
  luminance: 9   // de 0 a 15
});

// Um voxel do bloco 40, com a cor que está no registro.
const cubo = voxelObject(8, (ctx) => {
  ctx.setBlock(4, 4, 4, 40);
});
cubo.position.set(-0.5, 0, -0.5);

// Um piso de pedra, para mostrar a luz que o bloco emite.
const piso = voxelObject(16, (ctx) => {
  for (let x = 5; x < 10; x++)
    for (let z = 5; z < 10; z++)
      ctx.setBlock(x, 7, z, BLOCKS.stone);
});
piso.position.set(0.5, 0, 0.5);

const luz = new THREE.PointLight(
  blockRegistry.getColor(40),
  blockRegistry.getLightEmission(40)
);
luz.position.y = 1.8;

const cena = view3D({ target: [0, 0, 0], distance: 7.5 });
cena.add(piso);
cena.add(cubo);
cena.add(luz);

print('sólido:', blockRegistry.isSolid(40));
print('opaco:', blockRegistry.isOpaque(40));
print('luz emitida:', blockRegistry.getLightEmission(40));
print('luz perdida ao atravessar:', blockRegistry.getLightOpacity(40));
print('atrito do chão:', blockRegistry.getSlipperiness(40));`,
      en: `blockRegistry.register({
  id: 40,
  name: 'amethyst',
  color: 0x9b6cf6,
  solid: true,
  opaque: true,
  luminance: 9   // from 0 to 15
});

// One voxel of block 40, in the colour held in the registry.
const cube = voxelObject(8, (ctx) => {
  ctx.setBlock(4, 4, 4, 40);
});
cube.position.set(-0.5, 0, -0.5);

// A stone floor, to show the light the block emits.
const floor = voxelObject(16, (ctx) => {
  for (let x = 5; x < 10; x++)
    for (let z = 5; z < 10; z++)
      ctx.setBlock(x, 7, z, BLOCKS.stone);
});
floor.position.set(0.5, 0, 0.5);

const light = new THREE.PointLight(
  blockRegistry.getColor(40),
  blockRegistry.getLightEmission(40)
);
light.position.y = 1.8;

const scene = view3D({ target: [0, 0, 0], distance: 7.5 });
scene.add(floor);
scene.add(cube);
scene.add(light);

print('solid:', blockRegistry.isSolid(40));
print('opaque:', blockRegistry.isOpaque(40));
print('light emitted:', blockRegistry.getLightEmission(40));
print('light lost when crossed:', blockRegistry.getLightOpacity(40));
print('ground friction:', blockRegistry.getSlipperiness(40));`
    }
  },
  when: {
    pt: 'Sempre. Todo tipo de voxel precisa ser registrado antes de o mundo ser criado, na função `setup` de cada worker. Para blocos que não são cubos, como uma flor, veja [Formas próprias](custom-shapes). Para água e lava, veja [Registrar um fluido](register-fluid).',
    en: 'Always. Every kind of voxel has to be registered before the world is created, in the `setup` function of each worker. For blocks that are not cubes, such as a flower, see [Custom shapes](custom-shapes). For water and lava, see [Registering a fluid](register-fluid).'
  },
  runsIn: {
    pt: 'Página, engine worker e chunk workers. Cada um tem o seu próprio registro.',
    en: 'Page, engine worker and chunk workers. Each one has its own registry.'
  },
  entry: "import { blockRegistry } from '@voxel/engine/worker';\nimport { blockRegistry } from '@voxel/engine/chunk-worker';",
  sections: [
    {
      title: { pt: 'Campos do bloco', en: 'Block fields' },
      intro: { pt: 'O objeto que `register` recebe.', en: 'The object `register` takes.' },
      entries: [
        { name: 'id', type: 'number', required: true, desc: { pt: 'De 0 a 1023. O vazio é -1, e está na constante `AIR`.', en: 'From 0 to 1023. Empty space is -1, held in the `AIR` constant.' } },
        { name: 'name', type: 'string', required: true, desc: { pt: 'Nome usado por `getByName`, sem diferenciar maiúsculas.', en: 'Name used by `getByName`, case-insensitive.' } },
        { name: 'color', type: 'number', required: true, desc: { pt: 'Cor em hexadecimal, como `0x9b6cf6`. A engine não usa texturas.', en: 'Hexadecimal colour, such as `0x9b6cf6`. The engine does not use textures.' } },
        { name: 'solid', type: 'boolean', def: 'true', desc: { pt: 'Barra o jogador, as entidades e o raio da mira.', en: 'Stops the player, entities and the aiming ray.' } },
        { name: 'opaque', type: 'boolean', def: 'true', desc: { pt: 'Barra a luz por completo, a não ser que `lightOpacity` diga outra coisa.', en: 'Blocks light entirely, unless `lightOpacity` says otherwise.' } },
        { name: 'transparent', type: 'boolean', def: 'false', desc: { pt: 'As faces dos blocos vizinhos continuam sendo desenhadas atrás dele, como em folhas e formas vazadas. O bloco em si sai com a cor cheia: só os fluidos são translúcidos.', en: 'The faces of neighbouring blocks are still drawn behind it, as with leaves and open shapes. The block itself is painted in full colour: only fluids are see-through.' } },
        { name: 'luminance', type: 'number', def: '0', desc: { pt: 'Luz emitida, de 0 a 15. Valores até 1 contam como fração: 0,6 vira 9.', en: 'Light emitted, from 0 to 15. Values up to 1 count as a fraction: 0.6 becomes 9.' } },
        { name: 'lightOpacity', type: 'number', def: '15 / 2 / 1', desc: { pt: 'Luz perdida ao atravessar, além de 1 por passo. O padrão é 15 em bloco opaco, 2 em fluido e 1 nos outros.', en: 'Light lost when crossed, on top of 1 per step. The default is 15 for opaque blocks, 2 for fluids and 1 for the rest.' } },
        { name: 'slipperiness', type: 'number', def: '0.6', desc: { pt: 'Quanto do movimento se conserva no chão. O gelo usa 0,98.', en: 'How much movement is kept on the ground. Ice uses 0.98.' } },
        { name: 'surfaceType', type: 'string', def: "'default'", desc: { pt: 'O material usado no brilho: `stone`, `foliage`, `magma`, `water` ou `lava`. Ver [Cor, superfície e luz](block-surface).', en: 'The material used for the shine: `stone`, `foliage`, `magma`, `water` or `lava`. See [Colour, surface and light](block-surface).' } },
        { name: 'density', type: 'number', def: '1000', desc: { pt: 'Massa de um metro cúbico, em kg. Só a física de corpos soltos a usa.', en: 'Mass of one cubic metre, in kg. Only the physics of loose bodies uses it.' } },
        { name: 'clings', type: 'boolean', desc: { pt: 'O bloco se segura nos vizinhos, mas não sustenta nada, como a folha de uma copa. Já vale para `sway: leaves`.', en: 'The block holds on to its neighbours but supports nothing, like a leaf in a tree. Already on for `sway: leaves`.' } },
        { name: 'meshType, meshBuilder', desc: { pt: 'Troca o cubo por outra forma. Ver [Formas próprias](custom-shapes).', en: 'Swaps the cube for another shape. See [Custom shapes](custom-shapes).' } },
        { name: 'fluid, flows, swimmable, fluidConfig', desc: { pt: 'Fazem do bloco um líquido. Ver [Registrar um fluido](register-fluid).', en: 'Turn the block into a liquid. See [Registering a fluid](register-fluid).' } },
        { name: 'air', type: 'boolean', def: 'false', desc: { pt: 'Trata o bloco como vazio: sem desenho e sem colisão.', en: 'Treats the block as empty: not drawn and no collision.' } }
      ]
    },
    {
      title: { pt: 'Métodos', en: 'Methods' },
      entries: [
        { name: 'register(config)', type: 'void', desc: { pt: 'Registra um bloco. Repetir um `id` substitui o anterior.', en: 'Registers a block. Reusing an `id` replaces the previous one.' } },
        { name: 'get(id)', type: 'BlockConfig | undefined', desc: { pt: 'A configuração completa, com os padrões preenchidos.', en: 'The full configuration, with defaults filled in.' } },
        { name: 'getByName(name)', type: 'BlockConfig | undefined', desc: { pt: 'A mesma busca, pelo nome.', en: 'The same lookup, by name.' } },
        { name: 'getAll()', type: 'BlockConfig[]', desc: { pt: 'Todos os blocos registrados nesta thread.', en: 'Every block registered on this thread.' } }
      ]
    },
    {
      title: { pt: 'Consultas rápidas', en: 'Fast queries' },
      intro: {
        pt: 'Leem tabelas prontas, sem buscar o objeto do bloco. Podem ser chamadas para cada voxel de um chunk.',
        en: 'They read ready-made tables instead of looking up the block object. They can be called for every voxel of a chunk.'
      },
      entries: [
        { name: 'isSolid(id), isOpaque(id), isTransparent(id)', type: 'boolean', desc: { pt: 'Colisão, bloqueio de luz e transparência. Um id sem registro conta como transparente.', en: 'Collision, light blocking and transparency. An unregistered id counts as transparent.' } },
        { name: 'isAir(id)', type: 'boolean', desc: { pt: 'Verdadeiro para ids negativos e para blocos com `air: true`.', en: 'True for negative ids and for blocks with `air: true`.' } },
        { name: 'isFluid(id), flows(id), isSwimmable(id)', type: 'boolean', desc: { pt: 'Se é líquido, se escorre e se dá para nadar nele.', en: 'Whether it is a liquid, whether it spreads and whether it can be swum in.' } },
        { name: 'isInteractable(id)', type: 'boolean', desc: { pt: 'Verdadeiro para o que não é ar nem fluido.', en: 'True for anything that is neither air nor fluid.' } },
        { name: 'getColor(id)', type: 'number', desc: { pt: 'A cor. Um id sem registro devolve branco.', en: 'The colour. An unregistered id returns white.' } },
        { name: 'getLightEmission(id), getLightOpacity(id)', type: 'number', desc: { pt: 'Luz emitida e luz perdida, de 0 a 15.', en: 'Light emitted and light lost, from 0 to 15.' } },
        { name: 'getSlipperiness(id)', type: 'number', desc: { pt: 'O atrito usado pelo jogador.', en: 'The friction used by the player.' } }
      ]
    }
  ],
  cautions: [
    {
      pt: '**Registre em todos os workers.** Um bloco registrado só no engine worker sai branco e sem colisão nos chunks gerados.',
      en: '**Register in every worker.** A block registered only in the engine worker comes out white and without collision in generated chunks.'
    },
    {
      pt: '**Um fluido precisa de `solid: false` e `opaque: false`.** Os dois começam em `true`, e sem isso o jogador anda sobre a água.',
      en: '**A fluid needs `solid: false` and `opaque: false`.** Both start as `true`, and without that the player walks on water.'
    },
    {
      pt: '**A luz só funciona em ids até 127.** Acima disso, o bloco não emite luz e a luz passa por ele. Deixe os primeiros ids para blocos que brilham ou fazem sombra.',
      en: '**Light only works for ids up to 127.** Above that, the block emits no light and light passes through it. Keep the first ids for blocks that glow or cast shade.'
    },
    {
      pt: '**No raymarch, o maior id é 254.** Ficar até 127 gasta metade da memória. Ver [Malha ou raymarch](mesh-or-raymarch).',
      en: '**In raymarch, the highest id is 254.** Staying within 127 uses half the memory. See [Mesh or raymarch](mesh-or-raymarch).'
    }
  ],
  related: ['block-surface', 'custom-shapes', 'register-fluid', 'run-chunk-worker'],
  source: 'engine/blocks/BlockRegistry.ts'
};
