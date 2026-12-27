import { runV3SoakSuite } from '../dist/index.js';

const report = runV3SoakSuite();
if (!report.allPassed || report.ruleset !== 'v3-p2' || report.seeds.length < 15) throw new Error('Incomplete V3 soak');
console.log(JSON.stringify(report, null, 2));
