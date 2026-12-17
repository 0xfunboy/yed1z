/** Local operator only. node scripts/studio-marea.ts <private kit> <new directory> */
/** Linux x86_64 lab kit, explicitly provisioned by operator.
 * Extract Godot_v4.5.1-stable_linux.x86_64.zip as godot, and templates/linux_release.x86_64
 * from Godot_v4.5.1-stable_export_templates.tpz as linux_release.x86_64. Verify both with
 * https://github.com/godotengine/godot-builds/releases/download/4.5.1-stable/SHA512-SUMS.txt
 * Extract blender-4.5.3-linux-x64.tar.xz as blender/ after verifying SHA-256 from
 * https://download.blender.org/release/Blender4.5/blender-4.5.3.sha256
 * Include Xvfb and xvfb-run from Ubuntu resolute xvfb 2:21.1.22-1ubuntu1.3.
 * Keep the whole kit private (0700). The runner pins executables, not every shared library.
 * Requires bubblewrap, mawk, prlimit, xauth, XKB, fonts and Mesa software rendering.
 */
import {mkdir,rm,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {buildMarea} from '../src/studio/adapters.ts';
import {hash} from '../src/util.ts';

const [kit,destination]=process.argv.slice(2);
if(!kit||!destination)throw Error('Indica la cartella privata del kit e una nuova cartella di consegna');
const output=resolve(destination);
const cancel=new AbortController();
process.once('SIGINT',()=>cancel.abort());
process.once('SIGTERM',()=>cancel.abort());
const {signal}=cancel;
const start=new Date().toISOString();
const {steps,artifacts,sources,pins}=await buildMarea(resolve(kit),signal,()=>signal.throwIfAborted());
await mkdir(output,{mode:0o700});
try {
    const files=[];
    for(const [name,bytes] of Object.entries({...sources,...artifacts})){
        signal.throwIfAborted();
        await writeFile(join(output,name),bytes,{flag:'wx',mode:name==='Lume.x86_64'?0o700:0o600});
        files.push({name,bytes:Buffer.byteLength(bytes),sha256:hash(bytes)});
    }
    const report=JSON.stringify({start,steps,pins,files},null,2)+'\n';
    await writeFile(join(output,'receipt.json'),report,{flag:'wx'});
    process.stdout.write(report);
} catch(error){
    await rm(output,{recursive:true,force:true});
    throw error;
}
