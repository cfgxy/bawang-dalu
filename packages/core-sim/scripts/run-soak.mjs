import { runM2SoakSuite } from '../dist/index.js';

try {
  console.log(JSON.stringify(runM2SoakSuite(), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
