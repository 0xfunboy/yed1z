#!/usr/bin/env -S -i /usr/bin/node
/** Installed root-owned after type stripping. Arguments and inherited environment grant no authority. */
import { spawn } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';

const configPath='/etc/yed1z/web-browser.json';
const fail=()=>{process.stderr.write('YED1Z public browser sandbox unavailable\n');process.exit(78);};
if(process.argv.length!==2||process.platform!=='linux')fail();
const trusted=(path:string)=>{const entry=statSync(path);if(entry.uid!==0||(entry.mode&0o022))fail();};
try {
    if(readFileSync('/proc/self/attr/current','utf8').trim()!=='yed1z-public-browser (enforce)')fail();
    trusted(configPath);trusted('/usr/bin/node');trusted(realpathSync('/usr/bin/env'));trusted('/usr/bin/bwrap');
    const config:unknown=JSON.parse(readFileSync(configPath,'utf8'));
    if(!config||typeof config!=='object'||!('executable' in config)||config.executable!=='/opt/yed1z/web-browser/chrome')fail();
    const executable='/opt/yed1z/web-browser/chrome';
    if(realpathSync(executable)!==executable)fail();trusted(executable);trusted('/opt/yed1z/web-browser');
    // Bubblewrap inherits the child's open descriptors; only its PID-1 reaper closes extras.
    const args=['--die-with-parent','--unshare-all','--new-session','--clearenv','--cap-drop','ALL',
        '--ro-bind','/usr/lib','/usr/lib','--symlink','usr/lib','/lib',
        '--ro-bind-try','/usr/lib64','/usr/lib64','--symlink','usr/lib64','/lib64',
        '--ro-bind','/usr/bin/prlimit','/runtime/prlimit',
        '--ro-bind','/opt/yed1z/web-browser','/browser','--proc','/proc','--dev','/dev','--tmpfs','/tmp',
        '--ro-bind-try','/usr/share/fonts','/usr/share/fonts','--ro-bind-try','/usr/share/fontconfig','/usr/share/fontconfig',
        '--ro-bind-try','/etc/fonts','/etc/fonts','--setenv','HOME','/tmp','--setenv','LANG','C.UTF-8','--chdir','/tmp',
        '--','/runtime/prlimit','--cpu=20','--nofile=256','--core=0','--','/browser/chrome',
        '--headless','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check',
        '--renderer-process-limit=2','--disable-webgl','--disable-3d-apis','--mute-audio',
        '--disable-background-networking','--disable-component-update','--disable-sync','--disable-extensions',
        '--disable-domain-reliability','--disable-breakpad','--disable-crash-reporter',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--user-data-dir=/tmp/profile','--remote-debugging-pipe','about:blank'];
    const child=spawn('/usr/bin/bwrap',args,{cwd:'/tmp',env:{},stdio:['ignore','inherit','inherit',3,4]});
    child.once('error',fail);child.once('exit',(code,signal)=>process.exit(signal?1:code??1));
    process.on('SIGTERM',()=>child.kill('SIGTERM'));process.on('SIGINT',()=>child.kill('SIGTERM'));
}catch{fail();}
