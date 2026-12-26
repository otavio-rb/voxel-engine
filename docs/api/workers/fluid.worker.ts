/** Worker de fluido da documentação: o mesmo arquivo de duas linhas que uma aplicação escreve. */
import { runFluidWorker } from '../../../engine/runtime/FluidRuntime';
import { registerDocsContent } from '../content';

runFluidWorker({ setup: registerDocsContent });
