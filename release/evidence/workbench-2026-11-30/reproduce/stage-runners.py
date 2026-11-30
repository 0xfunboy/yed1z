import pathlib,json,hashlib,subprocess,shlex,os,copy
os.umask(0o077)
qa=pathlib.Path(__file__).parent
source=pathlib.Path('/home/funboy/.local/share/yed1z-control-room/config.json')
config=json.loads(source.read_text())
runner=qa/'candidate/dist/runner.mjs'
digest=hashlib.sha256(runner.read_bytes()).hexdigest()
destination='/home/funboy/.local/share/yed1z/releases/workbench-'+digest[:12]
staged=[]; reports=[]
for target in config['targets']:
    if target['kind']!='ssh':continue
    ssh=['ssh','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8',target['sshHost']]
    previous=json.loads(subprocess.check_output(ssh+['cat '+shlex.quote(target['remoteConfig'])],timeout=20))
    node=copy.deepcopy(previous)
    original=next(t for t in node['targets'] if t['id']==target['id'])
    assert original['resourceMachineId']==target['resourceMachineId']
    home=copy.deepcopy(original);home['id']+='-home';home['workspaceRoot']='/home/funboy';home['workspaceSubdirectoriesOnly']=True
    node['targets'].append(home)
    # Only stage new immutable files. Existing targets and journals are untouched.
    subprocess.run(ssh+['install -d -m 700 '+shlex.quote(destination)],check=True,timeout=20)
    for name,content in [('runner.mjs',runner.read_bytes()),('node.json',(json.dumps(node,indent=2)+'\n').encode())]:
        command='umask 077; cat > '+shlex.quote(destination+'/'+name)+'.tmp && mv '+shlex.quote(destination+'/'+name)+'.tmp '+shlex.quote(destination+'/'+name)+' && chmod 400 '+shlex.quote(destination+'/'+name)
        subprocess.run(ssh+[command],input=content,check=True,timeout=30)
    observed=subprocess.check_output(ssh+['sha256sum '+shlex.quote(destination+'/runner.mjs')],text=True,timeout=20).split()[0]
    assert observed==digest
    target['remoteRunner']=destination+'/runner.mjs';target['remoteConfig']=destination+'/node.json'
    alias=copy.deepcopy(target);alias['id']+='-home';alias['workspaceRoot']='/home/funboy';alias['workspaceSubdirectoriesOnly']=True
    staged.append(alias)
    reports.append({'targetId':target['id'],'alias':alias['id'],'runnerSha256':digest,'journalPreserved':original['runnerStateDirectory'],'generation':original.get('runnerGeneration',1)})
config['targets'].extend(staged)
(qa/'config-staged.json').write_text(json.dumps(config,indent=2)+'\n')
(qa/'targets-staged.json').write_text(json.dumps(config['targets'],indent=2)+'\n')
(qa/'runner-staging.json').write_text(json.dumps({'runners':reports,'productionConfigChanged':False},indent=2)+'\n')
print('Staged',len(reports),'runners and home aliases; sha256',digest)
