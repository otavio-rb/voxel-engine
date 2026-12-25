Comandos são texto. Execute da página com `engine.sendCommand('/time', ['noon'])`, ou ligue-os a um chat seu. As respostas chegam no evento `chat:message`.

## Mundo e jogador

| Comando | Efeito |
| --- | --- |
| `/help` | Lista os comandos |
| `/time <hora>` | `day`, `noon`, `sunset`, `night`, `midnight`, ou um ângulo em radianos |
| `/fly`, `/walk` | Voar sem colisão, ou andar |
| `/gamemode <modo>` | `survival` anda, `creative` voa |
| `/tp <x> <y> <z>` | Teleporta |
| `/spawn` | Volta ao ponto inicial |
| `/regen [tipo]` | Refaz o mundo, ou carrega outro |
| `/set render distance <n>` | Alcance horizontal, em chunks |
| `/set player gravity <n>` | Gravidade do jogador |
| `/set chunk height <n>` | Altura do chunk, em mundos antigos |
| `/fluid [modo]` | Ver [Fluidos](fluids#controlar-em-execucao) |

## Imagem

| Comando | Efeito |
| --- | --- |
| `/shaders <nível>` | `off`, `low`, `medium`, `high`, `ultra` ou `on`. Sem nada, desliga |
| `/resolution [auto\|off\|0.25 a 1]` | Resolução interna |
| `/tonemap <curva>` | `aces`, `agx`, `hable` ou `reinhard` |
| `/exposure`, `/temperature`, `/grain`, `/vignette` | Ajustes de cor e filme |
| `/bloom`, `/ssao`, `/godrays`, `/postfx` | Liga, desliga e regula cada efeito |
| `/shadows`, `/shadowsoft`, `/shadowstep`, `/shadowsnap` | Sombras do sol |
| `/bobbing` | Balanço da câmera ao andar |

## Diagnóstico

| Comando | Efeito |
| --- | --- |
| `/wireframe` | Mostra a malha dos chunks |
| `/brickmap` | Escreve no console o uso da memória do raymarch |

`/help` mostra os argumentos de cada um.

## Criar um comando

@code plugin.ts

O primeiro argumento aceita uma lista de nomes, e os seguintes funcionam como apelidos. `description` e `usage` aparecem no `/help`. `ctx.commands.entries()` devolve todos, para montar um autocompletar.
