/** Measure bundled code locally. This command never contacts a registry or uploads a lockfile. */
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isBuiltin} from 'node:module';
import {sourceRoot} from './build-root.ts';

type Package = {
    version:string; dev?:boolean; optional?:boolean; integrity?:string; license?:string; hasInstallScript?:boolean;
    dependencies?:Record<string,string>; devDependencies?:Record<string,string>; optionalDependencies?:Record<string,string>;
};
type Lock = {packages:Record<string,Package>};
type Supplement = {lockSha256:string;licenseByName:Record<string,string>};
const sha256=(data:string)=>createHash('sha256').update(data).digest('hex');
const read=(file:string)=>readFile(sourceRoot+file,'utf8');

export function inventory(raw:string,supplement?:Supplement) {
    // All declarations in the supplement were checked against this exact lock.
    if(supplement&&sha256(raw)!==supplement.lockSha256)throw new Error('Review media licenses after lockfile change');
    const {packages}=JSON.parse(raw) as Lock;
    const root=packages[''];
    const direct={...root.dependencies,...root.devDependencies,...root.optionalDependencies};
    return Object.entries(packages).filter(([location])=>!!location).map(([location,p])=>{
        const name=location.split('node_modules/').at(-1)!;
        const license=p.license??supplement?.licenseByName[name];
        if(!p.version||!p.integrity||!license?.trim())throw new Error('Missing version, integrity or license for '+location);
        const purl='pkg:npm/'+name.split('/').map(encodeURIComponent).join('/')+'@'+encodeURIComponent(p.version);
        return {
            location,name,version:p.version,purl,direct:location==='node_modules/'+name&&Object.hasOwn(direct,name),
            dev:!!p.dev,optional:!!p.optional,integrity:p.integrity,license,licenseSource:p.license?'lockfile':'npm-registry',
            installScript:!!p.hasInstallScript,bundledBy:[] as string[]
        };
    });
}

const targets=[
    'ops/studio3d/main.ts','ops/studio-unreal/main.ts','ops/studioshot/main.ts','ops/media/run.ts',
    'src/server.ts','src/cli.ts','src/node-bridge.ts','src/execution/runner-entry.ts',
    'src/execution/typescript-worker.ts','scripts/update-native-runtimes.ts',
    'web/app.ts','web/cockpit.ts','web/classic-hud.ts','vscode/src/extension.ts'
];

export async function auditBundles(){
    const files=['package-lock.json','ops/media/package-lock.json','scripts/media-licenses.json','THIRD_PARTY_NOTICES.md'];
    const inputs=await Promise.all(files.map(read));
    const inputSha256=Object.fromEntries(files.map((file,i)=>[file,sha256(inputs[i])]));
    const modules=inventory(inputs[0]);
    const mediaLock=inventory(inputs[1],JSON.parse(inputs[2]));
    const packages=new Map(modules.map(p=>[p.location,p]));
    const bundled=[];
    for(const entry of targets){
        const remote=entry==='ops/media/run.ts',web=entry.startsWith('web/'),editor=entry.startsWith('vscode/');
        const worker=entry.endsWith('typescript-worker.ts');
        const {metafile}=await build({
            absWorkingDir:sourceRoot,entryPoints:[entry],write:false,bundle:true,metafile:true,
            format:web?'iife':editor||worker?'cjs':'esm',platform:web?'browser':'node',minify:worker,
            target:web?'es2022':editor?'node20':remote||entry.includes('update-native-runtimes')?'node22':'node24',
            external:editor?['vscode']:remote?['sharp']:[],preserveSymlinks:true
        });
        const output=Object.values(metafile.outputs)[0];
        const packageFiles=new Set<string>();
        for(const [name,input] of Object.entries(output.inputs)){
            if(!input.bytesInOutput||!name.includes('node_modules/'))continue;
            const key=name.match(/^(.+\/)?node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
            const pkg=key&&packages.get(key);
            if(!pkg)throw new Error('Unresolved package in '+entry);
            if(!pkg.bundledBy.length){
                const installed=JSON.parse(await read(pkg.location+'/package.json'));
                if(installed.name!==pkg.name||installed.version!==pkg.version)throw new Error('Installed package differs from lock at '+pkg.location);
            }
            if(!pkg.bundledBy.includes(entry))pkg.bundledBy.push(entry);
            packageFiles.add(pkg.location+'@'+pkg.version);
        }
        const external=output.imports.filter(i=>i.external&&!isBuiltin(i.path)).map(i=>i.path);
        const restricted=entry.startsWith('ops/studio3d/')||entry.startsWith('ops/studio-unreal/');
        if(restricted&&(packageFiles.size||external.length))throw new Error('Unapproved package in '+entry);
        bundled.push({entry,packages:[...packageFiles].sort(),external:[...new Set(external)].sort(),restricted});
    }
    return {version:1,node:process.version,inputSha256,bundled,modules,mediaLock};
}

if(import.meta.main){
    const report=await auditBundles();
    if(process.argv[2]==='--check')console.log('Studio 3D and Unreal bundles use only project code and Node built-ins.');
    else console.log(JSON.stringify(report,null,2));
}
