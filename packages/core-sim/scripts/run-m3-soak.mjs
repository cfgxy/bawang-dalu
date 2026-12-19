import { runM3SoakSuite } from '../dist/index.js';

const report = runM3SoakSuite();
if (!report.allPassed || report.totalGames !== 93) throw new Error('Incomplete M3 soak');
console.log(JSON.stringify(report, null, 2));
