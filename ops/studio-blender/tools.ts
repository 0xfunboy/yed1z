import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {closeSync,lstatSync,openSync,readSync,realpathSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ensure} from '../studio3d/types.ts';

// Reviewed Linux x86_64 maintenance kit. Dependencies must come from the trusted installation.
const pins={
    'blender/blender':'5e15447670804c855fef6033ac9b8fd82696b762095becf0df79b1c2f8034397',
    'godot':'db07cae7de644278a1884d4552bdf2bca3f5d30131b18faf3a0c4d730080b199',
    'linux_release.x86_64':'54cc228405e5be61934192e3bc5461c91dcb4a3275578b29a869557a4322e79c',
    'ffmpeg':'435742141dfce2c60b59f902b0779c7d857659f12bd83d2ef07cb7cc6f85e774',
    'ffprobe':'a1186a6f8d9d36a20c9108b35c71aa59b0858eb7d7b425f3359fa3879c67f631',
    'index.js':'78deff9ea85743e86461c2d14fae76e7fc3ca0432e652f62948066b55fa16f0d',
    'gltf_validator.dart.js':'b73a7b2d455ac217567725138b46d826a13d7d1bb0c88c15f7c571bfb349298c'
};
export type Mount=[string,string];
export function hash(file:string){
    const fd=openSync(file,'r'),h=createHash('sha256'),b=Buffer.alloc(1024**2);
    try{for(let n;(n=readSync(fd,b))>0;)h.update(b.subarray(0,n));}
    finally{closeSync(fd);}
    return h.digest('hex');
}
export function trusted(kit:string,video:string,validator:string,game:boolean){
    const owners=[0,process.getuid!()];
    const names=(Object.keys(pins) as (keyof typeof pins)[]).filter(n=>game||!['godot','linux_release.x86_64'].includes(n));
    for(const n of names){
        const root=resolve(n.startsWith('ff')?video:n.endsWith('.js')?validator:kit);
        const file=join(root,n),s=lstatSync(file);
        ensure(realpathSync(file)===file&&owners.includes(s.uid)&&!(s.mode&0o022)&&s.isFile()&&hash(file)===pins[n],
            'Unverified maintenance tool '+n);
    }
    return Object.fromEntries(names.map(n=>[n,pins[n]]));
}

/** Only trusted fixed argv and private job paths enter this process boundary. */
export function isolated(stage:string,argv:string[],read:Mount[],write:Mount[]=[],cwd='/tmp',timeout=90000){
    const args=['-n','16','/usr/bin/prlimit','--cpu=720:730','--fsize=201326592','--nofile=512','--core=0','--',
        '/usr/bin/bwrap','--die-with-parent','--unshare-all','--new-session','--clearenv','--cap-drop','ALL','--hostname','studio',
        '--ro-bind','/usr','/usr','--symlink','usr/bin','/bin','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64',
        '--ro-bind','/etc/ld.so.cache','/etc/ld.so.cache','--ro-bind','/etc/fonts','/etc/fonts',
        '--dev','/dev','--proc','/proc','--size',String(512*1024**2),'--tmpfs','/tmp','--tmpfs','/run','--tmpfs','/dev/shm',
        '--dir','/profile','--dir','/profile/config','--dir','/profile/cache','--dir','/profile/runtime',
        ...read.flatMap(([from,to])=>['--ro-bind',from,to]),
        ...write.flatMap(([from,to])=>['--bind',from,to]),
        '--setenv','HOME','/profile','--setenv','TMPDIR','/tmp','--setenv','PATH','/usr/bin','--setenv','LANG','C.UTF-8',
        '--setenv','XDG_CONFIG_HOME','/profile/config','--setenv','XDG_CACHE_HOME','/profile/cache',
        '--setenv','XDG_RUNTIME_DIR','/profile/runtime','--setenv','USER','studio','--setenv','OMP_NUM_THREADS','2',
        '--setenv','OPENBLAS_NUM_THREADS','1','--chdir',cwd,...argv];
    process.stderr.write('Running '+stage+'\n');
    const r=spawnSync('/usr/bin/nice',args,{env:{},timeout,killSignal:'SIGKILL',maxBuffer:12*1024**2,encoding:'utf8'});
    ensure(!r.error&&r.status===0&&!/^(?:ERROR:|SCRIPT ERROR:|Traceback)/m.test((r.stdout??'')+'\n'+(r.stderr??'')),
        'Isolated '+stage+' failed. Verify the approved kit, limits and project input.');
    return r.stdout;
}

/** Ask the approved engine itself for its compiled licenses. Keep notices with the executable. */
export function notices(kit:string,work:string,out:string){
    const root=join(work,'notices');
    mkdirSync(root);
    const script=join(root,'credit.gd'),text='Godot-notices.txt';
    writeFileSync(script,[
        'extends SceneTree','func _initialize():',
        '    var f := FileAccess.open("/out/Godot-notices.txt", FileAccess.WRITE)',
        '    f.store_line("Lantern Quay uses Godot Engine 4.5.1")',
        '    f.store_line(Engine.get_license_text())',
        '    for entry in Engine.get_copyright_info():',
        '        f.store_line(JSON.stringify(entry, "  "))',
        '    var licenses := Engine.get_license_info()',
        '    for name in licenses:',
        '        f.store_line(name)',
        '        f.store_line(licenses[name])',
        '    f.close()','    quit()',''
    ].join('\n'),{flag:'wx'});
    isolated('Godot credits',['/godot','--headless','--script','/out/credit.gd'],[[join(kit,'godot'),'/godot']],[[root,'/out']]);
    const file=join(root,text),s=lstatSync(file);
    ensure(s.isFile()&&s.nlink===1&&s.size>8192&&s.size<8*1024**2,'Missing Godot notices');
    renameSync(file,join(out,text));
}
