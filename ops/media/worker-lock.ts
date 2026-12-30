import {spawnSync} from 'node:child_process';
import {closeSync,constants,fstatSync,openSync,readFileSync} from 'node:fs';
import {hostname} from 'node:os';
import {join} from 'node:path';

function openPrivate(root:string,name:string,flags:number){
    const fd=openSync(join(root,name),flags|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
    try{
        const info=fstatSync(fd);
        if(!info.isFile()||info.nlink!==1||info.uid!==process.getuid!()||(info.mode&0o022))
            throw Error('Invalid worker file');
        return fd;
    } catch(error){closeSync(fd);throw error;}
}

// Linux flock is attached to the open file description shared with the child.
// Keep the original descriptor open through cancellation, cleanup and process exit.
export function acquireMediaLock(root:string){
    const identity=openPrivate(root,'worker-host',constants.O_RDONLY);
    try{
        if(fstatSync(identity).size>256)throw Error('Incorrect worker');
        const expected=readFileSync(identity,'utf8').replace(/\r?\n$/,'');
        if(!expected||expected.toLowerCase()!==hostname().toLowerCase())throw Error('Incorrect worker');
    } finally {closeSync(identity);}
    const fd=openPrivate(root,'runtime.lock',constants.O_RDWR|constants.O_CREAT);
    try{
        const result=spawnSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','ignore','ignore',fd],timeout:5000});
        if(result.status!==0)throw Error('GPU busy');
        return fd;
    } catch(error){closeSync(fd);throw error;}
}
