/** Release gate: the RC6 restyling must not change the installed home dashboard. */
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const args=process.argv.slice(2), options=new Map<string,string>();
for(let i=0;i<args.length;i+=2){if(!['--baseline','--output'].includes(args[i]) || !args[i+1])throw new Error('Usage: node scripts/verify-dashboard.ts --baseline /original/RC5 [--output report.json]');options.set(args[i],args[i+1]);}
if(!options.has('--baseline'))throw new Error('An explicit original source checkout is required.');
const root=fileURLToPath(new URL('..',import.meta.url)), baseline=path.resolve(options.get('--baseline')!);
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
async function files(directory:string,prefix:string):Promise<string[]>{
    const entries=await readdir(path.join(directory,prefix),{withFileTypes:true});
    return (await Promise.all(entries.map(entry=>entry.isDirectory()?files(directory,path.posix.join(prefix,entry.name)):entry.isFile()?[path.posix.join(prefix,entry.name)]:[]))).flat();
}
const paths=[...await files(baseline,'static'),...await files(baseline,'dist/classic'),
    'web/classic-hud.ts','web/cockpit.ts','web/cockpit.html','web/cockpit.css','src/public-dashboard.ts'];
const checks=await Promise.all(paths.map(async file=>{const [before,after]=await Promise.all([readFile(path.join(baseline,file)),readFile(path.join(root,file))]);return {file,sha256:digest(after),baselineSha256:digest(before),unchanged:before.equals(after)};}));
const report={schema:1,checkedAt:new Date().toISOString(),baselineVersion:JSON.parse(await readFile(path.join(baseline,'package.json'),'utf8')).version,
    candidateVersion:JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version,status:checks.every(item=>item.unchanged)?'passed':'failed',checks};
if(options.has('--output'))await writeFile(path.resolve(options.get('--output')!),JSON.stringify(report,null,2)+'\n');
process.stdout.write(`Dashboard preservation: ${checks.filter(item=>item.unchanged).length}/${checks.length} files byte-identical.\n`);
for(const item of checks.filter(item=>!item.unchanged))process.stderr.write(item.file+' changed\n');
if(report.status==='failed')process.exitCode=1;
