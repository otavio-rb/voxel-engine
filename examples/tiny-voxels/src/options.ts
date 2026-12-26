import { SETTINGS, choicesOf, reloadWithSettings, saveSettings, type Settings } from './settings';

type Choice = 'voxels' | 'distance' | 'resolution' | 'effects' | 'controls' | 'sensitivity' | 'invertY' | 'gestures' | 'deadzone' | 'playerHeight' | 'sound' | 'animals' | 'leaves' | 'wind' | 'grass' | 'fpsLimit';

/** `for`: em que aparelho a opcao aparece; `pc`: nunca no celular. `reload`: so vale depois de recarregar o mundo. */
const ROWS: Array<{ key: Choice; name: string; text: Record<string, string> | ((value: unknown) => string); for: string; pc?: boolean; reload?: boolean }> = [
  { key: 'controls', name: 'Controles', for: 'keyboard touch pad', text: { auto: 'Automático', touch: 'Toque', keyboard: 'Teclado' } },
  { key: 'playerHeight', name: 'Altura do Personagem', for: 'keyboard touch pad', text: (m) => `${Number(m).toFixed(2).replace('.', ',')} m` },
  { key: 'sound', name: 'Som', for: 'keyboard touch pad', text: { off: 'Desligado', low: 'Baixo', medium: 'Médio', high: 'Alto' } },
  { key: 'animals', name: 'Animais', for: 'keyboard touch pad', text: { off: 'Nenhum', few: 'Poucos', many: 'Muitos' } },
  { key: 'leaves', name: 'Folhas Caindo', for: 'keyboard touch pad', text: { true: 'Sim', false: 'Não' } },
  { key: 'wind', name: 'Vento', for: 'keyboard touch pad', text: { off: 'Desligado', breeze: 'Brisa', strong: 'Forte' } },
  { key: 'grass', name: 'Grama', for: 'keyboard touch pad', text: { voxels: 'Nova', simple: 'Simples (mais FPS)' }, reload: true },
  { key: 'sensitivity', name: 'Sensibilidade', for: 'touch pad', text: { 1: 'Mínima', 2: 'Baixa', 3: 'Média', 4: 'Alta', 5: 'Máxima' } },
  { key: 'gestures', name: 'Tocar na Tela', for: 'touch', text: { true: 'Constrói e Quebra', false: 'Só Olha' } },
  { key: 'invertY', name: 'Eixo Y', for: 'touch pad', text: { false: 'Normal', true: 'Invertido' } },
  { key: 'deadzone', name: 'Zona Morta', for: 'pad', text: { 0.08: 'Pequena', 0.15: 'Média', 0.25: 'Grande' } },
  { key: 'fpsLimit', name: 'Limite de FPS', for: 'keyboard touch pad', pc: true, text: { 90: '90', 0: 'Sem limite' } },
  { key: 'resolution', name: 'Resolução', for: 'phone', text: { auto: 'Automática', low: 'Baixa', medium: 'Média', high: 'Alta' } },
  { key: 'effects', name: 'Efeitos', for: 'phone', text: { low: 'Leves', medium: 'Médios', high: 'Completos' } },
  { key: 'distance', name: 'Distância', for: 'phone', text: { near: 'Perto', medium: 'Média', far: 'Longe' }, reload: true },
  { key: 'voxels', name: 'Voxel', for: 'keyboard touch pad', text: { 12: '8 cm', 25: '4 cm' }, reload: true }
];

/**
 * Um botao por opcao: cada toque passa para a escolha seguinte. As que mudam o mundo inteiro so
 * valem ao recarregar, entao esperam o jogador pedir, para ele nao perder o que construiu.
 */
export function buildOptions(box: HTMLElement, changed: (key: keyof Settings) => void): void {
  const loaded = { ...SETTINGS };
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'mc-btn options-reload';
  reload.innerText = 'Recarregar com o novo mundo (apaga o que foi construído)';
  reload.hidden = true;
  reload.addEventListener('click', reloadWithSettings);

  for (const row of ROWS) {
    if (SETTINGS.phone ? row.pc : row.for === 'phone') continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mc-btn';
    button.dataset.option = row.key;
    if (row.for !== 'phone') button.dataset.for = row.for;
    const show = () => { button.innerText = `${row.name}: ${typeof row.text === 'function' ? row.text(SETTINGS[row.key]) : row.text[String(SETTINGS[row.key])]}`; };
    button.addEventListener('click', () => {
      const all = choicesOf(row.key) as readonly unknown[];
      (SETTINGS as unknown as Record<string, unknown>)[row.key] = all[(all.indexOf(SETTINGS[row.key]) + 1) % all.length];
      show();
      saveSettings();
      if (row.reload) reload.hidden = !ROWS.some((r) => r.reload && SETTINGS[r.key] !== loaded[r.key]);
      else changed(row.key);
    });
    show();
    box.append(button);
  }
  box.append(reload);
}
