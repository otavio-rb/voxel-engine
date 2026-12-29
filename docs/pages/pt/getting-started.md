## Instalação

A engine ainda não está publicada no npm. Use o repositório direto:

```
git clone https://github.com/otavio-rb/voxel-engine.git
cd voxel-engine
npm install
npm run dev
```

O jogo de exemplo abre em `http://localhost:5173/` e este manual em `http://localhost:5173/docs/`. É preciso Node.js 18 ou mais novo e um navegador com WebGL 2 e `OffscreenCanvas`.

Para usar a engine em outro projeto, aponte a dependência para a pasta `engine/`, que é um pacote com três entradas:

```
"dependencies": { "@voxel/engine": "file:../voxel-engine/engine" }
```

O pacote expõe TypeScript, sem etapa de build. No Vite, inclua `@voxel/engine` em `optimizeDeps.exclude` e libere a pasta em `server.fs.allow`.

## Os cinco arquivos de um mundo

Um mundo precisa de uma página, dois workers e um arquivo de conteúdo que os dois workers dividem. Os arquivos abaixo estão completos: copie os cinco para uma pasta e o mundo abre.

### 1. A página

@code start/index.html | index.html

O canvas ocupa sempre a janela inteira. A engine o redimensiona sozinha.

### 2. A thread principal

@code start/main.ts | main.ts

`start` liga a simulação e tenta prender o ponteiro. O navegador só permite isso depois de um clique, e por isso o clique no canvas chama `lockPointer` de novo.

### 3. O engine worker

@code start/engine.worker.ts | engine.worker.ts

### 4. O chunk worker

@code start/chunk.worker.ts | chunk.worker.ts

### 5. O conteúdo

@code start/content.ts | content.ts

> [!aviso] Os registros de blocos e geradores existem uma vez **por thread**. Chame a mesma função `setup` nos dois workers. Se o engine worker não conhecer os blocos, o mundo aparece, mas colisão, mira e fluidos não funcionam.

O gerador se chama `default` porque é o nome que a dimensão padrão procura. Para usar outro nome, registre uma [dimensão](dimensions) que aponte para ele.

## Controles

| Entrada | Efeito |
| --- | --- |
| W, A, S, D | Andar ou voar |
| Espaço | Pular, ou subir em voo |
| Shift | Agachar, ou descer em voo |
| Ctrl, ou W duas vezes | Correr |

A engine entrega o clique, a roda e as teclas, mas não decide o que fazem: ver [Cliques](runtime#cliques). Menu, chat, inventário e barra de blocos são da sua aplicação, e há uma versão pronta em `examples/game/ui/` e `examples/shared/`.

## Próximo passo

Leia [Arquitetura](architecture) para entender o que pode rodar em cada thread. Depois, escolha entre [gerar o mundo](procedural-generation) e [carregá-lo de fora](async-loading).
