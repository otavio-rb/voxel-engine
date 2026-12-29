import type { ModulePage } from '../types';
import { api, code, e, t, table } from '../write';

const ENGINE_WORKER = t('Engine worker.', 'Engine worker.');
const from = (names: string) => `import { ${names} } from '@voxel/engine/worker';`;

export const PHYSICS: ModulePage[] = [
  {
    id: 'kinematic-body',
    lead: t('Uma caixa que se move contra os voxels: cai, desliza, bate em paredes e sobe degraus.', 'A box that moves against voxels: it falls, slides, hits walls and climbs steps.'),
    demo: {
      hint: t('Com `stepHeight` menor que 1, a caixa para no primeiro degrau. Com 1, ela sobe a escada.', 'With `stepHeight` below 1, the box stops at the first step. With 1, it climbs the stairs.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [15, 5, 16], distance: 32, targetTps: 60,
  fill(ctx) {
    for (let x = 0; x < 32; x++)
      for (let z = 12; z < 20; z++) {
        const degrau = Math.max(0, Math.min(6, Math.floor((x - 8) / 3)));
        for (let y = 0; y <= degrau; y++) ctx.setBlock(x, y, z, degrau % 2 ? BLOCKS.stone : BLOCKS.snow);
      }
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(8, 17, 40);

const corpo = new KinematicBody({ dimensions: { width: 1.6, height: 2.4 } });
const caixa = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 1.6), new THREE.MeshLambertMaterial({ color: 0xff8a3d }));
cena.add(caixa);

const voltar = () => { corpo.position.set(2, 6, 16); corpo.velocity.set(0, 0, 0); };
voltar();
slider('stepHeight', { min: 0, max: 1.5, value: 1, step: 0.25 }, (altura) => { corpo.stepHeight = altura; });
buttons({ '«Voltar ao início|Back to start»': voltar });

cena.onTick((ms) => {
  corpo.velocity.x = 0.09;
  corpo.stepPhysics(cena.world, ms / 16.67);

  // «position fica nos pés; a malha fica no centro.|position sits at the feet; the mesh at the centre.»
  caixa.position.copy(corpo.position);
  caixa.position.y += 1.2;
  hud('isGrounded: ' + corpo.isGrounded + ' · x ' + corpo.position.x.toFixed(1));
  if (corpo.position.x > 31) voltar();
});`)
    },
    when: t('Para qualquer coisa que precise colidir com o terreno. O [jogador](player) e as [entidades](entities) já usam um por dentro.', 'For anything that needs to collide with the terrain. The [player](player) and the [entities](entities) already use one inside.'),
    runsIn: ENGINE_WORKER,
    entry: from('KinematicBody'),
    sections: [
      api('Opções', 'Options', [
        e('dimensions', '{ width, height, depth? }', '!', 'O tamanho da caixa, em voxels.', 'The box size, in voxels.'),
        e('gravity', 'number', '0.008', 'Aceleração para baixo, por passo de 1/60 de segundo.', 'Downward acceleration, per step of 1/60 of a second.'),
        e('friction', 'number', '0.9', 'Quanto da velocidade horizontal sobra a cada passo.', 'How much horizontal velocity remains after each step.'),
        e('stepHeight', 'number', '0', 'O maior degrau que o corpo sobe sozinho.', 'The highest step the body climbs by itself.'),
        e('eyeHeight', 'number', '0', 'Altura de `position` acima dos pés.', 'Height of `position` above the feet.'),
        e('unitScale', 'number', '1', 'Voxels por bloco, para mundos de voxel pequeno.', 'Voxels per block, for worlds with small voxels.')
      ]),
      api('Métodos', 'Methods', [
        e('stepPhysics(world, dtScale?, applyGravity?, onCollision?)', 'void', '', "Um passo completo: gravidade, movimento e atrito. `onCollision` recebe o eixo, `'x'`, `'y'` ou `'z'`.", "A full step: gravity, movement and friction. `onCollision` receives the axis, `'x'`, `'y'` or `'z'`."),
        e('moveAndCollide(world, dx, dy, dz, sneakEdge?)', 'MoveResult', '', 'Só move. O resultado diz quanto andou e em quais eixos bateu. Com `sneakEdge`, o corpo não cai de beiradas.', 'Only moves. The result tells how far it went and which axes it hit. With `sneakEdge`, the body does not fall off edges.'),
        e('checkCollisionAt(position, world)', 'boolean', '', 'Se a caixa caberia ali.', 'Whether the box would collide there.'),
        e('getBounds(position?)', 'AABB', '', 'Os limites da caixa: `minX`, `maxX` e os demais.', 'The box limits: `minX`, `maxX` and the others.'),
        e('KinematicBody.intersectsSolid(world, box)', 'boolean', '', 'Testa uma caixa qualquer, sem criar um corpo.', 'Tests any box, without creating a body.')
      ]),
      api('Propriedades', 'Properties', [
        e('position, velocity', 'Vector3', '', 'Posição e velocidade. A velocidade é em voxels por passo.', 'Position and velocity. Velocity is in voxels per step.'),
        e('isGrounded', 'boolean', '', 'Se há chão sob o corpo.', 'Whether there is ground under the body.'),
        e('followGround', 'boolean', 'false', 'Acompanha o chão ao descer, em vez de cair a cada degrau. Útil com voxels pequenos.', 'Follows the ground when going down, instead of falling at each step. Useful with small voxels.')
      ])
    ],
    cautions: [
      t('**A caixa não gira nem empurra outras caixas.** Só há colisão entre ela e o terreno.', '**The box does not rotate or push other boxes.** There is only collision between it and the terrain.'),
      t('**`dtScale` conta passos de 1/60 de segundo.** Use `deltaMs / 16.67`, ou o valor que o evento `fixedUpdate` entrega.', '**`dtScale` counts steps of 1/60 of a second.** Use `deltaMs / 16.67`, or the value the `fixedUpdate` event delivers.')
    ],
    related: ['entities', 'player', 'raycast-voxel', 'game-loop'],
    source: 'engine/physics/AABBPhysics.ts'
  },
  {
    id: 'raycast-voxel',
    lead: t('Segue uma linha reta pela grade e devolve o primeiro voxel que ela encontra.', 'Follows a straight line through the grid and returns the first voxel it meets.'),
    demo: {
      hint: t('O raio varre as colunas. O contorno marca o voxel, e a seta mostra a face atingida.', 'The ray sweeps the columns. The outline marks the voxel, and the arrow shows the face it hit.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [15, 4, 16], distance: 34,
  fill(ctx) {
    for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) ctx.setBlock(x, 0, z, BLOCKS.stone);
    for (const [x, z, id] of [[24, 6, 3], [18, 12, 4], [26, 16, 9], [20, 21, 11], [25, 27, 8]])
      for (let y = 1; y < 8; y++) for (let i = 0; i < 9; i++) ctx.setBlock(x + i % 3, y, z + Math.floor(i / 3), id);
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(6, 26, 36);

const origem = new THREE.Vector3(2, 4.5, 16);
const direcao = new THREE.Vector3();
const alcance = 30;

const linha = new THREE.ArrowHelper(direcao, origem, 1, 0xff5a3d, 0, 0);
const seta = new THREE.ArrowHelper(direcao, origem, 3, 0x7ee787, 1, 0.7);
const contorno = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.05, 1.05, 1.05)),
  new THREE.LineBasicMaterial({ color: 0xffffff })
);
cena.add(linha); cena.add(seta); cena.add(contorno);

let tempo = 0;
cena.onFrame((ms) => {
  tempo += ms / 1000;
  const angulo = Math.sin(tempo * 0.6) * 0.62;
  direcao.set(Math.cos(angulo), 0, Math.sin(angulo));

  const acerto = raycastVoxel(cena.world, origem, direcao, alcance);

  linha.setDirection(direcao);
  linha.setLength(acerto ? acerto.distance : alcance, 0.001, 0.001);
  contorno.visible = seta.visible = acerto !== null;
  if (!acerto) return hud('null');

  contorno.position.copy(acerto.blockPos).addScalar(0.5);
  seta.position.copy(acerto.point);
  seta.setDirection(acerto.faceNormal);
  hud(blockRegistry.get(acerto.blockType).name + ' · ' + acerto.distance.toFixed(1) + ' voxels');
});`)
    },
    when: t('Para saber o que está na mira ou sob o ponteiro, medir distâncias ou testar se um ponto vê o outro.', 'To know what is being aimed at or is under the pointer, measure distances or test whether one point sees another.'),
    runsIn: ENGINE_WORKER,
    entry: from('raycastVoxel, raycastFromCamera, pointAhead'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'plugin.ts', text: `const hit = raycastFromCamera(ctx.world, ctx.camera, 50);

if (hit) ctx.world.setBlockAt(hit.blockPos.x, hit.blockPos.y, hit.blockPos.z, 1);` }] },
      api('Parâmetros', 'Parameters', [
        e('world', '{ getBlock(x, y, z) }', '!', 'O mundo, ou qualquer objeto com `getBlock`.', 'The world, or any object with `getBlock`.'),
        e('origin', 'Vector3', '!', 'De onde o raio sai.', 'Where the ray starts.'),
        e('direction', 'Vector3', '!', 'Para onde ele vai. Precisa ter comprimento 1.', 'Where it goes. It must have length 1.'),
        e('maxDistance', 'number', '8', 'O alcance, em voxels.', 'The range, in voxels.'),
        e('isSolidPredicate(id)', '(id: number) => boolean', '', 'Decide quais blocos param o raio. Sem ele, param todos, menos os fluidos.', 'Decides which blocks stop the ray. Without it, all do, except fluids.')
      ]),
      api('Resultado', 'Result', [
        e('blockPos', 'Vector3', '', 'O voxel atingido.', 'The voxel that was hit.'),
        e('blockType', 'number', '', 'O id do bloco.', 'The block id.'),
        e('faceNormal', 'Vector3', '', 'A face atingida. Some a `blockPos` para achar o voxel vizinho, onde um bloco novo entraria.', 'The face that was hit. Add it to `blockPos` to find the neighbouring voxel, where a new block would go.'),
        e('point', 'Vector3', '', 'O ponto exato.', 'The exact point.'),
        e('distance', 'number', '', 'A distância da origem.', 'The distance from the origin.')
      ], t('Devolve `null` quando nada é atingido.', 'Returns `null` when nothing is hit.')),
      api('Pela câmera', 'From the camera', [
        e('raycastFromCamera(world, camera, maxDistance?)', 'VoxelRaycastHit | null', '', 'O mesmo raio, pelo centro da imagem.', 'The same ray, through the centre of the image.'),
        e('pointAhead(camera, distance)', 'Vector3', '', 'Um ponto na frente da câmera, para quando não há nada na mira.', 'A point in front of the camera, for when nothing is being aimed at.')
      ])
    ],
    cautions: [
      t('**O que não carregou conta como vazio.** O raio atravessa e devolve `null`, mesmo que exista terreno ali.', '**What has not loaded counts as empty.** The ray goes through and returns `null`, even if there is terrain there.'),
      t('**Objetos Three.js não são vistos.** Para eles, use o `Raycaster` do Three.js.', '**Three.js objects are not seen.** For them, use the Three.js `Raycaster`.')
    ],
    related: ['read-and-edit', 'voxel-tool', 'kinematic-body'],
    source: 'engine/physics/VoxelRaycaster.ts'
  },
  {
    id: 'player',
    lead: t('Um corpo com câmera em primeira pessoa, que anda, corre, pula, nada e voa.', 'A body with a first-person camera that walks, runs, jumps, swims and flies.'),
    demo: {
      hint: t('O jogador visto de fora. As teclas são apertadas pelo código, que pula nos obstáculos.', 'The player seen from outside. The keys are pressed by the code, which jumps at the obstacles.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [16, 3, 16], distance: 30, targetTps: 60,
  fill(ctx) {
    for (let z = 0; z < 32; z++)
      for (let x = 14; x < 19; x++) {
        const buraco = z > 8 && z < 11;
        const degrau = (z > 15 && z < 20) || z === 24;
        if (!buraco) ctx.setBlock(x, 0, z, BLOCKS.stone);
        if (degrau) ctx.setBlock(x, 1, z, BLOCKS.sand);
      }
  }
});
cena.controls.autoRotate = false;
cena.camera.position.set(34, 12, 24);

const olhos = new THREE.PerspectiveCamera();  // «a câmera do jogador|the player camera»
const player = new Player({ camera: olhos, world: cena.world, mode: 'normal' });

const { width, height, eyeHeight } = player.getDimensions();
const corpo = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), new THREE.MeshLambertMaterial({ color: 0xff8a3d }));
cena.add(corpo);

const voltar = () => player.teleport(16.5, 1 + eyeHeight, 31, 0, 0);
voltar();
player.onKeyDown('w');

let correndo = false;
buttons({ '«Andar ou correr|Walk or run»': () => {
  correndo = !correndo;
  correndo ? player.onKeyDown('Control') : player.onKeyUp('Control');
} });

cena.onTick((ms) => {
  const { x, y, z } = player.body.position;
  const pes = y - eyeHeight;
  const parede = cena.world.isBlockSolid(x, pes + 0.5, z - 0.8);
  const vazio = !cena.world.isBlockSolid(x, pes - 0.5, z - 0.4) && z > 1;
  parede || vazio ? player.onKeyDown(' ') : player.onKeyUp(' ');

  player.update(ms);
  corpo.position.set(x, pes + height / 2, z);
  if (z < 0.5 || y < -4) voltar();
  hud('isGrounded: ' + player.isGrounded + ' · isSprinting: ' + player.isSprinting);
});`)
    },
    when: t('A engine cria um sozinha. Para uma aplicação sem jogador, passe `player: false` em [runEngineWorker](run-engine-worker) e mova `ctx.camera` você mesmo.', 'The engine creates one by itself. For an application without a player, pass `player: false` to [runEngineWorker](run-engine-worker) and move `ctx.camera` yourself.'),
    runsIn: t('Engine worker, em `ctx.player`.', 'Engine worker, in `ctx.player`.'),
    entry: from('Player, MOVEMENT, scaleMovement'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'engine.worker.ts', text: `runEngineWorker({
  createChunkWorker,
  player: { stepHeight: 1, movement: { WALK_SPEED: 0.13 } },
  plugins: [{
    name: 'start-walking',
    setup(ctx) {
      ctx.on('start', () => ctx.player?.setMode('normal'));
    }
  }]
});` }] },
      table('Controles', 'Controls', [t('Tecla', 'Key'), t('Andando', 'Walking'), t('Voando', 'Flying')], [
        [t('W, A, S, D'), t('Anda', 'Walks'), t('Voa', 'Flies')],
        [t('Espaço', 'Space'), t('Pula, ou nada para cima', 'Jumps, or swims up'), t('Sobe', 'Goes up')],
        [t('Shift'), t('Agacha e não cai de beiradas', 'Crouches and does not fall off edges'), t('Desce', 'Goes down')],
        [t('Ctrl, ou W duas vezes', 'Ctrl, or W twice'), t('Corre', 'Runs'), t('Ctrl também desce', 'Ctrl also goes down')]
      ]),
      api('Opções', 'Options', [
        e('mode', "'normal' | 'debug'", "'debug'", "`'normal'` anda, com gravidade. `'debug'` voa e atravessa paredes.", "`'normal'` walks, with gravity. `'debug'` flies and goes through walls."),
        e('dimensions', '{ width, height, eyeHeight }', '0.6, 1.8, 1.62', 'O corpo, em voxels.', 'The body, in voxels.'),
        e('scale', 'number', '1', 'Tamanho e velocidade em relação ao normal.', 'Size and speed relative to normal.'),
        e('stepHeight', 'number', '0.6', 'O maior degrau que ele sobe sem pular.', 'The highest step it climbs without jumping.'),
        e('followGround', 'boolean', 'false', 'Suaviza a descida em mundos de voxel pequeno.', 'Smooths the way down in worlds with small voxels.'),
        e('movement', 'Partial<MovementTable>', '', 'Troca valores da tabela `MOVEMENT`, por blocos e passos de 50 ms.', 'Changes values of the `MOVEMENT` table, in blocks and steps of 50 ms.'),
        e('voidResetY', 'number | null', '-500', 'Abaixo desta altura, ele volta ao início. Com `null`, cai para sempre.', 'Below this height, it goes back to the start. With `null`, it falls forever.')
      ], t('Em `runEngineWorker`, vão no campo `player`. O modo e a escala têm campos próprios. Os comprimentos já vêm multiplicados por `voxelsPerBlock`.', 'In `runEngineWorker`, they go in the `player` field. The mode and the scale have their own fields. Lengths already come multiplied by `voxelsPerBlock`.')),
      api('Métodos', 'Methods', [
        e('teleport(x, y, z, yaw?, pitch?)', 'void', '', 'Muda de lugar. A posição é a dos olhos, e os ângulos são em radianos.', 'Changes place. The position is that of the eyes, and the angles are in radians.'),
        e('setMode(mode)', 'void', '', 'Alterna entre andar e voar.', 'Switches between walking and flying.'),
        e('setGravity(value)', 'void', '', 'A gravidade. 0,008 é a normal.', 'The gravity. 0.008 is normal.'),
        e('setScale(scale)', 'void', '', 'Muda o tamanho durante o uso.', 'Changes the size while running.'),
        e('applyForce(force)', 'void', '', 'Empurra o jogador.', 'Pushes the player.'),
        e('addCameraShake(intensity)', 'void', '', 'Treme a câmera.', 'Shakes the camera.'),
        e('getDimensions(), getMode()', '', '', 'O corpo e o modo atuais.', 'The current body and mode.'),
        e('onKeyDown(key), onKeyUp(key), onMouseMove(dx, dy)', 'void', '', 'As entradas. A engine já repassa as da página.', 'The inputs. The engine already forwards those of the page.')
      ]),
      api('Propriedades', 'Properties', [
        e('body', 'KinematicBody', '', 'O [corpo](kinematic-body), com posição e colisão.', 'The [body](kinematic-body), with position and collision.'),
        e('velocity', 'Vector3', '', 'Velocidade, em blocos por passo de 50 ms.', 'Velocity, in blocks per 50 ms step.'),
        e('isGrounded, isSprinting, isSneaking', 'boolean', '', 'O que ele está fazendo.', 'What it is doing.'),
        e('flySpeed', 'number', '1.8', 'Velocidade de voo.', 'Flying speed.'),
        e('viewBobbing', 'boolean', 'true', 'Balanço da câmera ao andar.', 'Camera sway while walking.')
      ])
    ],
    cautions: [
      t('**`ctx.player` é `null` com `player: false`.** Um plugin que serve aos dois casos precisa conferir.', '**`ctx.player` is `null` with `player: false`.** A plugin that serves both cases must check.'),
      t('**A posição é a dos olhos, não a dos pés.** Some `eyeHeight` à altura do chão antes de teleportar.', '**The position is that of the eyes, not the feet.** Add `eyeHeight` to the ground height before teleporting.')
    ],
    related: ['voxel-tool', 'kinematic-body', 'run-engine-worker', 'units'],
    source: 'engine/player/Player.ts'
  },
  {
    id: 'voxel-tool',
    lead: t('Edita o voxel na mira: mostra o contorno, tira com um botão, põe com o outro e repete enquanto ele está apertado.', 'Edits the targeted voxel: shows the outline, removes with one button, adds with the other and repeats while it is held.'),
    demo: {
      hint: t('Aponte para a parede e clique. Os botões trocam entre quebrar e colocar.', 'Point at the wall and click. The buttons switch between breaking and placing.'),
      code: code(`
const cena = voxelScene({
  size: 24, sky: false, target: [12, 7, 6], distance: 24,
  fill(ctx) {
    for (let x = 0; x < 24; x++) for (let z = 2; z < 12; z++) ctx.setBlock(x, 0, z, BLOCKS.stone);
    for (let x = 3; x < 21; x++) for (let y = 1; y < 12; y++) ctx.setBlock(x, y, 4, (x + y) % 2 ? BLOCKS.sand : BLOCKS.wood);
  }
});
cena.controls.autoRotate = false;
cena.controls.enabled = false;
cena.camera.position.set(15, 10, 24);

// «A mira é uma câmera que olha para onde o ponteiro está.|The aim is a camera that looks where the pointer is.»
const mira = new THREE.PerspectiveCamera();
const mao = new VoxelTool({ camera: mira, world: cena.world }, {
  reach: 40, material: BLOCKS.grass,
  after: ({ action, material }) => hud((action === 'add' ? '+ ' : '- ') + blockRegistry.get(material).name)
});
mao.setActive(true);  // «mostra o contorno|shows the outline»

let modo = 'remove';
buttons({
  '«Quebrar|Break»': () => { modo = 'remove'; },
  '«Colocar grama|Place grass»': () => { modo = 'add'; mao.material = BLOCKS.grass; },
  '«Colocar luz|Place light»': () => { modo = 'add'; mao.material = BLOCKS.glowstone; }
});

const mirar = (evento) => {
  const area = canvas.getBoundingClientRect();
  mira.position.copy(cena.camera.position);
  mira.lookAt(new THREE.Vector3(
    ((evento.clientX - area.left) / area.width) * 2 - 1,
    1 - ((evento.clientY - area.top) / area.height) * 2, 0.5
  ).unproject(cena.camera));
};
const clicar = (evento) => { mirar(evento); mao.apply(modo); };

canvas.addEventListener('pointermove', mirar);
canvas.addEventListener('click', clicar);
onStop(() => { canvas.removeEventListener('pointermove', mirar); canvas.removeEventListener('click', clicar); });

mira.position.copy(cena.camera.position);
mira.lookAt(12, 7, 5);
cena.onFrame((ms) => mao.update(ms));`)
    },
    when: t('Quando a pessoa edita o mundo com o ponteiro. A engine só entrega o clique: sem uma ferramenta, ele não faz nada. Para editar por programa, use [editSphere](read-and-edit).', 'When a person edits the world with the pointer. The engine only hands over the click: without a tool, it does nothing. To edit from code, use [editSphere](read-and-edit).'),
    runsIn: t('Engine worker, dentro de um [plugin](engine-context).', 'Engine worker, inside a [plugin](engine-context).'),
    entry: from('VoxelTool, type VoxelEdit, type VoxelEditEvent'),
    sections: [
      { title: t('Exemplo', 'Example'), intro: t('Tira uma esfera, põe um voxel e protege o piso.', 'Removes a sphere, adds one voxel and protects the floor.'), code: [{ label: 'build.plugin.ts', file: 'clicks.plugin.ts' }] },
      api('Opções', 'Options', [
        e('material', 'number', '0', 'O bloco que entra. Troque em `tool.material` quando a pessoa escolher outro.', 'The block that goes in. Change it in `tool.material` when the person chooses another.'),
        e('reach', 'number', '', 'O alcance, em voxels. Sem ele, são 8 blocos.', 'The reach, in voxels. Without it, 8 blocks.'),
        e('repeatMs', 'number', '70', 'Tempo entre edições com o botão apertado, em milissegundos.', 'Time between edits with the button held, in milliseconds.'),
        e('before(edit)', 'boolean | void', '', 'Chamada antes de editar. Mude `radius`, `center` ou `material`, ou devolva `false` para cancelar. Com `radius` zero, a edição é de um voxel.', 'Called before editing. Change `radius`, `center` or `material`, or return `false` to cancel. With a zero `radius`, it edits one voxel.'),
        e('after(event)', 'void', '', 'Chamada depois de cada edição.', 'Called after each edit.')
      ]),
      api('Métodos', 'Methods', [
        e('listen(ctx)', 'this', '', 'Liga o botão esquerdo a tirar e o direito a pôr, e emite `voxel:edit` no worker e na página.', 'Connects the left button to removing and the right one to adding, and emits `voxel:edit` in the worker and on the page.'),
        e('aim()', 'VoxelRaycastHit | null', '', 'O que está na mira.', 'What is being targeted.'),
        e('apply(action)', 'boolean', '', "Edita uma vez, com `'remove'` ou `'add'`.", "Edits once, with `'remove'` or `'add'`."),
        e('press(action), release(action)', 'void', '', 'Edita e repete até soltar.', 'Edits and repeats until released.'),
        e('setActive(active)', 'void', '', 'Mostra ou esconde o contorno. `listen` já faz isso ao prender o ponteiro.', 'Shows or hides the outline. `listen` already does it when the pointer locks.'),
        e('update(deltaMs)', 'void', '', 'Uma vez por quadro. `listen` já chama.', 'Once per frame. `listen` already calls it.')
      ]),
      api('Dentro de voxel:edit', 'Inside voxel:edit', [
        e('action', "'remove' | 'add'", '', 'O que aconteceu.', 'What happened.'),
        e('position, normal', '{ x, y, z }', '', 'O voxel editado e a face atingida.', 'The edited voxel and the face that was hit.'),
        e('material', 'number', '', 'O bloco que saiu ou que entrou.', 'The block that left or went in.'),
        e('radius', 'number', '', 'Raio da esfera, ou zero.', 'Radius of the sphere, or zero.')
      ])
    ],
    cautions: [
      t('**Com `listen`, só funciona com o ponteiro preso à página.** Com o ponteiro livre, aponte uma câmera para ele e chame `apply`, como na demonstração.', '**With `listen`, it only works with the pointer locked to the page.** With a free pointer, aim a camera at it and call `apply`, as in the demo.')
    ],
    related: ['player', 'read-and-edit', 'raycast-voxel', 'events'],
    source: 'engine/world/VoxelTool.ts'
  },
  {
    id: 'entities',
    lead: t('Objetos vivos no mundo: cada um tem um corpo que colide, uma malha e uma função `update`.', 'Living objects in the world: each has a body that collides, a mesh and an `update` function.'),
    demo: {
      hint: t('Cada caixa é uma entidade que pula quando toca o chão.', 'Each box is an entity that jumps when it touches the ground.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [16, 3, 16], distance: 32, targetTps: 60,
  fill(ctx) {
    for (let x = 4; x < 28; x++)
      for (let z = 4; z < 28; z++) {
        const beirada = x === 4 || x === 27 || z === 4 || z === 27;
        for (let y = 0; y < (beirada ? 3 : 1); y++) ctx.setBlock(x, y, z, beirada ? BLOCKS.stone : BLOCKS.snow);
      }
  }
});

class Saltador extends Entity {
  constructor(world, x, y, z) {
    super(world, { width: 1.4, height: 1.4 }, new THREE.Color().setHSL(Math.random(), 0.8, 0.6).getHex());
    this.position.set(x, y, z);
    this.friction = 0.99;
  }

  update(ms) {
    if (this.isGrounded) {
      const angulo = Math.random() * Math.PI * 2;
      this.velocity.set(Math.cos(angulo) * 0.09, 0.22, Math.sin(angulo) * 0.09);
    }
    this.applyPhysics(ms / 16.67);  // «move, colide e leva a malha junto|moves, collides and carries the mesh along»
  }
}

const entidades = new EntityManager(cena.scene);
const soltar = () => entidades.add(new Saltador(cena.world, 10 + Math.random() * 12, 10, 10 + Math.random() * 12));
for (let i = 0; i < 6; i++) soltar();

buttons({
  '«Soltar mais uma|Drop one more»': soltar,
  '«Remover uma|Remove one»': () => entidades.count && entidades.remove(entidades.getEntities()[0])
});

cena.onTick((ms) => {
  entidades.update(ms);
  hud('count: ' + entidades.count);
});`)
    },
    when: t('Para veículos, animais, itens no chão e tudo o que se mexe e colide. Para algo que só aparece, use um [objeto Three.js](three-objects).', 'For vehicles, animals, items on the ground and anything that moves and collides. For something that only appears, use a [Three.js object](three-objects).'),
    runsIn: t('Engine worker. O mundo já tem um gerente, em `ctx.world.getEntityManager()`, e chama `update` a cada passo.', 'Engine worker. The world already has a manager, in `ctx.world.getEntityManager()`, and calls `update` at every step.'),
    entry: from('Entity, entityRegistry'),
    sections: [
      { title: t('Exemplo de plugin', 'Plugin example'), code: [{ label: 'crates.plugin.ts', file: 'entity.ts' }] },
      api('Entity', 'Entity', [
        e('constructor(world, dimensions, color?)', '', '', 'Cria o corpo e uma caixa daquela cor.', 'Creates the body and a box of that colour.'),
        e('update(deltaMs)', 'void', '!', 'A sua lógica, a cada passo. O tempo é em milissegundos.', 'Your logic, at every step. The time is in milliseconds.'),
        e('applyPhysics(dtScale?)', 'void', '1', 'Aplica gravidade e colisão e leva a malha até o corpo. Chame dentro de `update`.', 'Applies gravity and collision and moves the mesh to the body. Call it inside `update`.'),
        e('onCollision(axis)', 'void', '', 'Chamado ao bater. Reescreva para reagir.', 'Called on impact. Override it to react.'),
        e('mesh', 'Mesh', '', 'A malha. Troque por um modelo seu no construtor.', 'The mesh. Replace it with a model of yours in the constructor.'),
        e('body, position, velocity, isGrounded, gravity, friction', '', '', 'O [corpo](kinematic-body) e atalhos para ele. `position` fica nos pés.', 'The [body](kinematic-body) and shortcuts to it. `position` sits at the feet.')
      ]),
      api('EntityManager', 'EntityManager', [
        e('add(entity)', 'void', '', 'Põe na cena e passa a atualizar.', 'Adds it to the scene and starts updating it.'),
        e('remove(entity)', 'void', '', 'Tira e libera a memória da malha.', 'Removes it and frees the mesh memory.'),
        e('getEntities(), count', 'Entity[], number', '', 'As entidades atuais.', 'The current entities.'),
        e('clear()', 'void', '', 'Remove todas.', 'Removes all.')
      ]),
      api('entityRegistry', 'entityRegistry', [
        e('register(type, factory)', 'void', '', 'Guarda uma função que cria a entidade, com um nome.', 'Stores a function that creates the entity, under a name.'),
        e('create(type, world, x, y, z)', 'Entity | undefined', '', 'Cria pelo nome. Falta passar o resultado a `add`.', 'Creates by name. You still pass the result to `add`.'),
        e('has(type), getAvailableTypes()', '', '', 'O que está registrado.', 'What is registered.')
      ], t('Opcional. Serve para criar entidades a partir de um comando ou de um arquivo.', 'Optional. Use it to create entities from a command or a file.'))
    ],
    cautions: [
      t('**Entidades não colidem entre si**, só com o terreno.', '**Entities do not collide with each other**, only with the terrain.'),
      t('**Onde o chunk não carregou não há chão.** Espere [`isColumnLoaded`](read-and-edit) antes de soltar uma entidade longe da câmera.', '**Where the chunk has not loaded there is no ground.** Wait for [`isColumnLoaded`](read-and-edit) before dropping an entity far from the camera.')
    ],
    related: ['kinematic-body', 'three-objects', 'voxel-particles', 'engine-context'],
    source: 'engine/entities/Entity.ts'
  },
  {
    id: 'bodies-within',
    lead: t('O jogador e as entidades ao alcance de um ponto, prontos para empurrar ou puxar.', 'The player and the entities within reach of a point, ready to push or pull.'),
    demo: {
      hint: t('Cada botão mexe nas caixas a menos de 14 voxels do centro.', 'Each button moves the boxes less than 14 voxels from the centre.'),
      code: code(`
const cena = voxelScene({
  size: 32, sky: false, target: [16, 3, 16], distance: 32, targetTps: 60,
  fill(ctx) {
    for (let x = 2; x < 30; x++) for (let z = 2; z < 30; z++) {
      const beirada = x === 2 || x === 29 || z === 2 || z === 29;
      for (let y = 0; y < (beirada ? 3 : 1); y++) ctx.setBlock(x, y, z, beirada ? BLOCKS.stone : BLOCKS.snow);
    }
  }
});

class «Caixa|Crate» extends Entity {
  update(ms) { this.applyPhysics(ms / 16.67); }
}
const entidades = new EntityManager(cena.scene);
for (let i = 0; i < 12; i++) {
  const caixa = new «Caixa|Crate»(cena.world, { width: 1.2, height: 1.2 }, 0xb5813f);
  caixa.position.set(8 + (i % 4) * 5, 2, 9 + Math.floor(i / 4) * 6);
  entidades.add(caixa);
}

const mundo = { getEntityManager: () => entidades };  // «em um plugin, é ctx.world|in a plugin, this is ctx.world»
const centro = new THREE.Vector3(16, 1, 16);
const mexer = (forca) => {
  for (const { away, proximity, push } of bodiesWithin(mundo, null, centro, 14)) {
    away.multiplyScalar(proximity * forca);
    away.y += 0.15;
    push(away);
  }
};

buttons({ '«Empurrar|Push»': () => mexer(0.6), '«Puxar|Pull»': () => mexer(-0.6) });
cena.onTick((ms) => entidades.update(ms));`)
    },
    when: t('Para explosões, ventos, ímãs e campos de atração. Para escavar junto, use [editSphere](read-and-edit).', 'For explosions, winds, magnets and attraction fields. To dig as well, use [editSphere](read-and-edit).'),
    runsIn: t('Engine worker.', 'Engine worker.'),
    entry: from('bodiesWithin, type BodyInReach'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'plugin.ts', text: `for (const { away, proximity, push } of bodiesWithin(ctx.world, ctx.player, center, 12)) {
  push(away.multiplyScalar(proximity * 0.4));
}` }] },
      api('Chamada', 'Call', [
        e('bodiesWithin(world, player, center, radius)', 'BodyInReach[]', '', 'Quem está a menos de `radius` voxels. Com `null` no jogador, só as entidades.', 'Whoever is less than `radius` voxels away. With `null` as the player, only the entities.')
      ]),
      api('BodyInReach', 'BodyInReach', [
        e('entity', 'Entity | null', '', 'A [entidade](entities), ou `null` para o jogador.', 'The [entity](entities), or `null` for the player.'),
        e('away', 'Vector3', '', 'Direção de tamanho 1, do ponto para o corpo.', 'Direction of length 1, from the point to the body.'),
        e('distance, proximity', 'number', '', 'A distância, e a proximidade: 1 no ponto e 0 no limite.', 'The distance, and the proximity: 1 at the point and 0 at the limit.'),
        e('push(velocity)', 'void', '', 'Soma uma velocidade, em voxels por passo.', 'Adds a velocity, in voxels per step.')
      ])
    ],
    cautions: [
      t('**A parede não protege.** A conta usa só a distância. Para isso, confira o caminho com [raycastVoxel](raycast-voxel).', '**Walls give no cover.** Only the distance counts. For that, check the path with [raycastVoxel](raycast-voxel).')
    ],
    related: ['entities', 'player', 'read-and-edit', 'scene-object'],
    source: 'engine/physics/bodies.ts'
  },
  {
    id: 'voxel-particles',
    lead: t('Cubinhos coloridos com física simples, para poeira, faíscas, respingos e explosões.', 'Small coloured cubes with simple physics, for dust, sparks, splashes and explosions.'),
    demo: {
      hint: t('Troque o efeito e mexa na gravidade.', 'Switch the effect and change the gravity.'),
      code: code(`
const cena = voxelScene({
  size: 16, sky: false, target: [8, 4, 8], distance: 19, targetTps: 60,
  fill(ctx) {
    for (let x = 1; x < 15; x++) for (let z = 1; z < 15; z++)
      if (Math.hypot(x - 7.5, z - 7.5) < 7) ctx.setBlock(x, 0, z, BLOCKS.basalt);
  }
});

const particulas = new VoxelParticles(cena.scene, cena.world);
const origem = { x: 8, y: 1.5, z: 8 };
const sorte = (forca) => (Math.random() - 0.5) * forca;
let gravidade = 0.04;

const faisca = (velocity, color) => particulas.emit({
  position: origem, velocity, color,
  size: 0.28, lifetime: 45, gravity: gravidade
});

let fonteLigada = true;
buttons({
  '«Fonte|Fountain»': () => { fonteLigada = !fonteLigada; },
  '«Explosão|Explosion»': () => {
    for (let i = 0; i < 250; i++) faisca({ x: sorte(0.9), y: Math.random() * 0.7, z: sorte(0.9) }, i % 2 ? 0xff8a3d : 0xffd166);
  }
});
slider('gravity', { min: -0.02, max: 0.1, value: 0.04, step: 0.01 }, (valor) => { gravidade = valor; });

cena.onTick((ms) => {
  if (fonteLigada) for (let i = 0; i < 3; i++) faisca({ x: sorte(0.16), y: 0.62, z: sorte(0.16) }, 0x4fb3ff);
  particulas.update(ms);
  hud('count: ' + particulas.count);
});`)
    },
    when: t('Para efeitos curtos e em grande número. Todas são desenhadas de uma vez só. Para algo que dura e tem comportamento, use uma [entidade](entities).', 'For short effects in large numbers. All are drawn in one go. For something that lasts and has behaviour, use an [entity](entities).'),
    runsIn: t('Engine worker. A engine já tem uma instância em `ctx.particles`, e ela já é atualizada.', 'Engine worker. The engine already has an instance in `ctx.particles`, and it is already updated.'),
    entry: from('VoxelParticles'),
    sections: [
      { title: t('Exemplo', 'Example'), code: [{ label: 'plugin.ts', text: `ctx.on<VoxelEditEvent>('voxel:edit', ({ position: pos }) => {
  for (let i = 0; i < 12; i++) {
    ctx.particles.emit({
      position: { x: pos.x + Math.random(), y: pos.y + Math.random(), z: pos.z + Math.random() },
      velocity: { x: 0, y: 0.1, z: 0 },
      color: 0x8a8d93
    });
  }
});` }] },
      api('Opções de emit', 'emit options', [
        e('position', '{ x, y, z }', '!', 'Onde nasce.', 'Where it is born.'),
        e('color', 'number', '!', 'A cor, como `0xff8800`.', 'The colour, such as `0xff8800`.'),
        e('velocity', '{ x, y, z }', '0, 0, 0', 'Em voxels por passo de 50 ms.', 'In voxels per 50 ms step.'),
        e('size', 'number', '0.15', 'O lado do cubo.', 'The side of the cube.'),
        e('lifetime', 'number', '20', 'A duração, em passos de 50 ms. 20 é 1 segundo.', 'The duration, in 50 ms steps. 20 is 1 second.'),
        e('gravity', 'number', '0.04', 'Aceleração para baixo. Um valor negativo faz subir.', 'Downward acceleration. A negative value makes it rise.'),
        e('drag', 'number', '0.98', 'Quanto da velocidade sobra a cada passo no ar.', 'How much velocity remains at each step in the air.'),
        e('groundFriction', 'number', '0.7', 'O mesmo, com a partícula no chão.', 'The same, with the particle on the ground.'),
        e('collide', 'boolean', 'true', 'Para nos blocos. Desligue em efeitos muito cheios.', 'Stops at blocks. Turn it off in very dense effects.'),
        e('shrink', 'boolean', 'true', 'Encolhe no último terço da vida, em vez de sumir de repente.', 'Shrinks in the last third of its life, instead of vanishing at once.')
      ]),
      api('Para criar uma instância', 'To create an instance', [
        e('new VoxelParticles(parent, world, options?)', '', '', 'A cena, o mundo para colidir e `maxParticles`.', 'The scene, the world to collide with and `maxParticles`.'),
        e('maxParticles', 'number', '2048', 'Acima disso, as mais antigas somem primeiro.', 'Above it, the oldest vanish first.'),
        e('update(deltaMs)', 'void', '', 'Um passo. Só na sua instância.', 'One step. Only for your instance.'),
        e('count', 'number', '', 'Quantas estão vivas.', 'How many are alive.'),
        e('dispose()', 'void', '', 'Libera a memória.', 'Frees the memory.')
      ])
    ],
    cautions: [
      t('**As unidades são voxels.** Em um mundo com `voxelsPerBlock` maior que 1, multiplique tamanho, velocidade e gravidade.', '**The units are voxels.** In a world with `voxelsPerBlock` above 1, multiply size, velocity and gravity.')
    ],
    related: ['entities', 'engine-context', 'register-fluid'],
    source: 'engine/effects/VoxelParticles.ts'
  }
];
