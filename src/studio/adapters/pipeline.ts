import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {lstat, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hash} from '../../util.ts';
import {describeFile} from '../../media/files.ts';
import {godotFiles} from './godot.ts';

// Blender's native operator bindings. Static recipe, no interpolation or external .blend files.
const lantern = `import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
for name,z,bottom,top,height,color in [
    ('Base',0.10,0.31,0.26,0.20,(0.08,0.05,0.09)),
    ('Stelo',0.51,0.10,0.08,0.68,(0.23,0.09,0.04)),
    ('Anello',0.86,0.28,0.28,0.09,(0.08,0.05,0.09)),
    ('Carta',1.14,0.23,0.28,0.49,(1.0,0.51,0.12)),
    ('Tetto',1.51,0.44,0.08,0.26,(0.18,0.06,0.05)),
    ('Punta',1.69,0.09,0.06,0.15,(1.0,0.62,0.2))
]:
    bpy.ops.mesh.primitive_cone_add(vertices=8,radius1=bottom,radius2=top,depth=height,location=(0,0,z))
    part=bpy.context.object
    part.name=name
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*color,1.0)
    part.data.materials.append(mat)
bpy.ops.export_scene.gltf(filepath='/work/lanterna.glb',export_format='GLB',export_yup=True)
`;

const pins: Record<string,string> = {
    godot:'db07cae7de644278a1884d4552bdf2bca3f5d30131b18faf3a0c4d730080b199',
    'blender/blender':'5e15447670804c855fef6033ac9b8fd82696b762095becf0df79b1c2f8034397',
    Xvfb:'4adf27968d6f78f329f88beb71cbd3d181fa2018850a95ae3716afae2ae236c9',
    'xvfb-run':'97e86a102eee7212bfa3bf87d452b27dd4f16ef6e68658eeae20bca63db2ceee',
    'linux_release.x86_64':'54cc228405e5be61934192e3bc5461c91dcb4a3275578b29a869557a4322e79c'
};

async function regularFile(root:string,name:string,limit:number) {
    const path=join(root,name);
    const stat=await lstat(path);
    if(!stat.isFile()||stat.size<1||stat.size>limit||await realpath(path)!==path)throw Error('File studio non valido');
    return readFile(path);
}

const exec=promisify(execFile);
const MiB=1024**2;

/**
 * Operator-only, fixed offline build. kit must be a dedicated private directory
 * of trusted, archive-verified distributions, never a project or a client path.
 * Only generated files cross the boundary. No inherited X11, GPU or home.
 */
export async function buildMarea(kit:string, signal:AbortSignal, revalidate:()=>void) {
    signal.throwIfAborted();
    revalidate();
    const meta=await lstat(kit);
    if(!meta.isDirectory() || await realpath(kit)!==kit || meta.mode & 0o022 || meta.uid!==process.getuid?.())
        throw Error('Kit privato richiesto');
    for(const [name,digest] of Object.entries(pins)){
        const bytes=await regularFile(kit,name,512*MiB);
        if(hash(bytes)!==digest)throw Error('Kit studio diverso dalla versione verificata');
    }
    const work=await mkdtemp(join(tmpdir(),'yed1z-marea-'));
    const steps:{name:string;durationMs:number}[]=[];
    const run=async(name:string,args:string[],marker?:string)=>{
        signal.throwIfAborted();
        revalidate();
        const started=performance.now();
        const flags=['--unshare-all','--unshare-user','--disable-userns','--die-with-parent','--new-session',
            '--ro-bind','/usr','/usr','--symlink','usr/lib','/lib','--symlink','usr/bin','/bin','--symlink','usr/lib64','/lib64',
            '--ro-bind','/etc/fonts','/etc/fonts','--symlink','/usr/bin/mawk','/etc/alternatives/awk',
            '--proc','/proc','--dev','/dev','--size',String(512*MiB),'--tmpfs','/tmp',
            '--ro-bind',kit,'/kit','--ro-bind',join(kit,'linux_release.x86_64'),
            '/tmp/.local/share/godot/export_templates/4.5.1.stable/linux_release.x86_64','--bind',work,'/work','--chdir','/work','--clearenv','--setenv','HOME','/tmp',
            '--setenv','PATH','/kit:/usr/bin','--setenv','LIBGL_ALWAYS_SOFTWARE','1','--setenv','LP_NUM_THREADS','3',
            '--setenv','OMP_NUM_THREADS','2','--setenv','OPENBLAS_NUM_THREADS','1',
            '/usr/bin/prlimit','--cpu=90','--fsize='+128*MiB,'--core=0','--',...args];
        const out=await exec('/usr/bin/bwrap',flags,{env:{},timeout:60000,killSignal:'SIGKILL',maxBuffer:MiB,signal})
            .catch(()=>{signal.throwIfAborted();throw Error('Avvio o esecuzione non riuscita · '+name);});
        if(/ERROR:/.test(out.stderr+out.stdout) || marker && !out.stdout.includes(marker))
            throw Error('Verifica non riuscita · '+name);
        steps.push({name,durationMs:Math.round(performance.now()-started)});
    };
    try{
        const sources=godotFiles();
        for(const [name,data] of Object.entries(sources)){
            await writeFile(join(work,name),data,{flag:'wx'});
        }
        await run('blender.export',['/kit/blender/blender','--background','--factory-startup','--disable-autoexec',
            '--threads','2','--python-exit-code','1','--python-expr',lantern]);
        const model=await regularFile(work,'lanterna.glb',4*MiB);
        describeFile('lanterna.glb',model,false);
        const godot=['/kit/godot','--headless'];
        await run('asset.import',[...godot,'--import']);
        await run('test.run',[...godot,'--script','test.gd','--','--with-model'],'MAREA_OK');
        await run('build.export',[...godot,'--export-release','Linux','/work/Lume.x86_64']);
        const binary=await regularFile(work,'Lume.x86_64',128*MiB);
        if(!binary.subarray(0,4).equals(Buffer.from('\x7fELF')))throw Error('Export Linux non valido');
        await run('game.capture',['/kit/xvfb-run','-a','/work/Lume.x86_64','--audio-driver','Dummy','--','--capture']);
        const artifacts:Record<string,Buffer>={'lanterna.glb':model,'Lume.x86_64':binary};
        artifacts['Godot-licenses.txt']=await regularFile(work,'Godot-licenses.txt',4*MiB);
        for(const name of ['marea.png','porto.png','tempio.png']){
            const image=await regularFile(work,name,8*MiB);
            describeFile(name,image,false);
            if(image.readUInt32BE(16)!==1280||image.readUInt32BE(20)!==800)throw Error('Risoluzione non valida');
            artifacts[name]=image;
        }
        if(artifacts['marea.png'].equals(artifacts['porto.png']))throw Error('Viste identiche');
        signal.throwIfAborted();
        revalidate();
        return {steps,artifacts,sources,pins:{...pins}};
    } finally {await rm(work,{recursive:true,force:true});}
}
