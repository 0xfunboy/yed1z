import hashlib,json,os,shutil,sqlite3,subprocess,tempfile,time
from pathlib import Path
qa=Path(__file__).resolve().parent
inp=Path('/home/funboy/Gateway')
current=qa/'candidate/dist'
rc4=Path('/home/funboy/yed1z-lab/consegne/2026-11-29-workspace-ssh/dist')
sources4=inp
backup=qa/'private-preflight-state'
access=Path('/home/funboy/.local/share/yed1z-ops/accesso-funboy/control-room.key')
node=Path('/home/funboy/.local/node-v24.18.0-linux-x64/bin/node')
def records(store):
 # Each connection is on the disposable copy so WAL recovery can run on original backup bytes.
 with sqlite3.connect(store/'control.sqlite') as db:
  out={}
  for kind in ['user','account','project','conversation','run','evidence','artifact']:
   dig=hashlib.sha256()
   for k,v in db.execute('select id,data from entities where kind=? order by id',(kind,)):
    
    if kind=='account':
     obj=json.loads(v);obj.pop('accessPolicy',None);v=json.dumps(obj,sort_keys=True)
    blob=k.encode()+b'\0'+v.encode();dig.update(len(blob).to_bytes(8,'big'));dig.update(blob)
   out[kind]=dig.digest()
  return out
def support(store):
 out=hashlib.sha256()
 paths=[store/'config.json',store/'master.key']
 for d in ['accounts','artifacts']:paths.extend(p for p in (store/d).rglob('*') if p.is_file() and not p.is_symlink())
 for p in sorted(paths):out.update(p.relative_to(store).as_posix().encode());out.update(hashlib.sha256(p.read_bytes()).digest())
 return out.digest(),len(paths)
def exercise(runtime,src,working):
 sandbox=['bwrap','--unshare-all','--die-with-parent','--new-session','--clearenv','--setenv','HOME','/tmp','--setenv','PATH','/usr/bin','--ro-bind','/usr','/usr','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64','--symlink','usr/bin','/bin','--proc','/proc','--dev','/dev','--tmpfs','/tmp','--ro-bind',str(node),'/node','--ro-bind',str(qa/'open.mjs'),'/canary.mjs','--ro-bind',str(src/'src'),'/source','--ro-bind',str(src/'package.json'),'/package.json','--ro-bind',str(runtime),'/runtime','--ro-bind',str(access),'/credential','--bind',str(working),'/state','--chdir','/state','/node','/canary.mjs','file:///runtime/server.mjs','file:///source/config.ts','/state','/credential']
 proc=subprocess.run(sandbox,capture_output=True,timeout=90)
 if proc.returncode:
  (qa/'private-error.log').write_bytes(proc.stderr);raise RuntimeError('Private diagnostic available')
 return json.loads(proc.stdout)
out={'date':time.strftime('%Y-%m-%dT%H:%M:%S%z'),'scope':'Existing offline team backup, separate network+PID+mount namespaces; no live writes or inference.','stages':[]}
with tempfile.TemporaryDirectory(dir=qa,prefix='private-') as tmp:
 root=Path(tmp);work=root/'work';shutil.copytree(backup,work,symlinks=True)
 stable=support(work);before=records(work)
 for caption,rt,src in [('open-previous-workspace-runtime',rc4,sources4),('open-workbench',current,inp),('restart-workbench',current,inp),('restore-offline-previous-runtime',rc4,sources4)]:
  if caption.startswith('restore'):
   shutil.rmtree(work);shutil.copytree(backup,work,symlinks=True)
  data=exercise(rt,src,work);unchanged=records(work)==before and stable==support(work)
  assert unchanged,caption
  out['stages'].append(dict(data,phase=caption,canonicalRecordsAndPrivateFilesUnchanged=unchanged))
 out['privateFilesCompared']=stable[1]
out['runtimeDigests']={'previous':json.loads((rc4/'build.json').read_text())['artifactDigest'],'workbench':json.loads((current/'build.json').read_text())['artifactDigest']}
out['accountComparison']='All account fields preserved except additive accessPolicy migration; native profile files and master key compared separately.'
(qa/'real-state-qualified.json').write_text(json.dumps(out,indent=2)+'\n')
print([(i['phase'],i['version'],i['counts']) for i in out['stages']])
