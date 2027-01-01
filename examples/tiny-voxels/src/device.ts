/** O que falta neste navegador para o jogo abrir, ou `null`. */
export function whatIsMissing(): string | null {
  if (!('transferControlToOffscreen' in HTMLCanvasElement.prototype)) {
    return 'Este navegador é antigo demais para o jogo. Atualize o Chrome e tente de novo.';
  }
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'Este aparelho não liberou o WebGL 2, que desenha o mundo. Atualize o navegador ou tente em outro aparelho.';
  try {
    const float = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    if (!float || float.precision < 23) return 'A placa de vídeo deste aparelho não tem a precisão que o mundo precisa.';
    if (gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) < 512) return 'A placa de vídeo deste aparelho não aceita texturas 3D do tamanho do mundo.';
    return null;
  } finally {
    // Celular aceita poucos contextos ao mesmo tempo: o do jogo vem a seguir.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Um aviso no lugar da tela preta. */
export function showNotice(title: string, text: string, reload = true): void {
  const box = document.getElementById('notice')!;
  box.querySelector('h1')!.innerText = title;
  box.querySelector('p')!.innerText = text;
  box.querySelector('button')!.hidden = !reload;
  box.classList.remove('hidden');
}
export const hideNotice = (): void => document.getElementById('notice')!.classList.add('hidden');
