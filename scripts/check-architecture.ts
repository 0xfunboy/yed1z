import {fileURLToPath} from 'node:url';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {analyzeArchitecture} from './architecture/analyze.ts';

const root=fileURLToPath(new URL('../',import.meta.url));
const report=analyzeArchitecture(root);
if(process.argv[2])writeFileSync(path.resolve(process.argv[2]),JSON.stringify(report,null,2)+'\n');
for(const item of report.violations)process.stderr.write(`${item.file}${item.line ? ':'+item.line : ''} ${item.code}: ${item.message}\n`);
process.stdout.write(`Architecture: ${report.files} modules, ${report.runtimeEdges} runtime dependencies, ${report.cycles.length} cycles, ${report.violations.length} violations.\n`);
if(report.violations.length)process.exitCode=1;
