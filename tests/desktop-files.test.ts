import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink, link, lstat, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { desktopFiles, desktopImage, desktopPreview } from '../vscode/src/desktop-files.ts';
import { locateFile } from '../src/execution/locate-file.ts';
import { hash } from '../src/util.ts';
import { explorerImageBytes, explorerImageMime } from '../src/shared/explorer-image.ts';

async function localFolder(t: test.TestContext) {
    const root = await realpath(await mkdtemp(join(tmpdir(),'yed1z-desktop-')));
    t.after(() => rm(root,{recursive:true,force:true}));
    return root;
}

test('Explorer accepts only supported raster signatures, independent of chat upload formats', () => {
    for (const [name, mime, header] of [
        ['a.apng','image/png','\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'],
        ['a.JPEG','image/jpeg','\xff\xd8\xff'],
        ['a.gif','image/gif','GIF89a'],
        ['a.webp','image/webp','RIFF\x22\x00\x00\x00WEBP'],
        ['a.ico','image/x-icon','\x00\x00\x01\x00\x01\x00'],
        ['a.bmp','image/bmp','BM'],
        ['a.avif','image/avif','\x00\x00\x00\x20ftypavif'],
    ] as const) {
        const content = Buffer.from(header.padEnd(40,'\0'),'latin1').toString('base64');
        assert.equal(explorerImageMime(name),mime);
        assert.equal(explorerImageBytes(content,mime),40);
        assert.equal(explorerImageBytes(content.slice(0,-1)+'!',mime),undefined);
        assert.equal(explorerImageBytes(content,'image/svg+xml'),undefined);
    }
    assert.equal(explorerImageMime('a.svg'),undefined);
    assert.equal(explorerImageMime('a.constructor'),undefined);
});

test('Desktop previews require the recorded digest and a supported file in the selected folder', async t => {
    const root = await localFolder(t);
    const content = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const bytes = Buffer.from(content,'base64');
    const digest = hash(bytes);
    const original = join(root,'logo.gif');
    await writeFile(original,bytes);
    assert.deepEqual(await desktopPreview(root,'logo.gif',digest),{
        path:'logo.gif',sha256:digest,content,mediaMime:'image/gif',bytes:bytes.length,
    });
    for (const invalid of [undefined,{},'',digest.toUpperCase(),digest+'1',hash('other')])
        await assert.rejects(desktopPreview(root,'logo.gif',invalid));
    await writeFile(join(root,'other.glb'),bytes);
    await writeFile(join(root,'raw.svg'),bytes);
    await symlink(original,join(root,'link.gif'));
    for (const name of ['../logo.gif','.ssh/logo.gif','link.gif','other.glb','raw.svg','logo.gif:alt.gif'])
        await assert.rejects(desktopPreview(root,name,digest));
    await link(original,join(root,'hard.gif'));
    await assert.rejects(desktopPreview(root,'hard.gif',digest));
    const wav = Buffer.from('524946462600000057415645666d74201000000001000100401f0000803e00000200100064617461020000000000','hex');
    await writeFile(join(root,'sound.wav'),wav);
    assert.equal((await desktopPreview(root,'sound.wav',hash(wav))).mediaMime,'audio/wav');
    await assert.rejects(desktopImage(root,'sound.wav'));
});

test('local Explorer reads a selected raster only, without following links or exposing protected data', async t => {
    const root = await localFolder(t);
    const content = 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const bytes = Buffer.from(content,'base64');
    const original = join(root,'logo.gif');
    await writeFile(original,bytes);
    const image = await desktopImage(root,'logo.gif');
    assert.equal(image.imageMime,'image/gif');
    assert.equal(image.content,content);
    assert.equal(image.bytes,bytes.length);
    await symlink(original,join(root,'link.gif'));
    await writeFile(join(root,'spoof.png'),bytes);
    await writeFile(join(root,'raw.svg'),'<svg/>');
    for (const name of ['../logo.gif','.ssh/logo.gif','link.gif','spoof.png','raw.svg','logo.gif:alt.gif'])
        await assert.rejects(desktopImage(root,name));
    await link(original,join(root,'hard.gif'));
    await assert.rejects(desktopImage(root,'hard.gif'));
});

test('abbreviated chat links locate exact basenames including Artifacts without following links or entering protected trees', async t => {
    const root = await localFolder(t);
    for (const subtree of ['A/Artifacts/shots','B/gallery','.ssh','A/build','A/.config']) {
        await mkdir(join(root,subtree),{recursive:true});
        await writeFile(join(root,subtree,'scene.png'),'');
    }
    await symlink(join(root,'B'),join(root,'link'));
    await writeFile(join(root,'old-scene.png'),'');
    const first = {name:'scene.png',kind:'file',path:join(root,'A','Artifacts','shots','scene.png')};
    const second = {name:'scene.png',kind:'file',path:join(root,'B','gallery','scene.png')};
    assert.deepEqual((await desktopFiles(root,'locate','scene.png'))?.entries,[first,second]);
    assert.deepEqual((await locateFile(root,'scene.png',AbortSignal.timeout(2000),path=>path===join(root,'B'))).entries,[first]);
    await assert.rejects(locateFile(root,'scene.png',AbortSignal.abort()),{name:'AbortError'});
    await assert.rejects(desktopFiles(root,'locate','scene.png','cursor'));
    for (const invalid of ['../scene.png','A/scene.png','A\\scene.png','scene.png:stream','..'])
        await assert.rejects(desktopFiles(root,'locate',invalid));
});

test('chat link search keeps exact suffixes reachable past wide adjacent trees without following aliases',async t=>{
    const root=await localFolder(t);
    const subtree='team/game/actors';
    for (const dir of ['archive',subtree,'team/demo','other/actors','.ssh/actors','team/game/hidden']) {
        await mkdir(join(root,dir),{recursive:true});
    }
    for (const dir of [subtree,'other/actors','.ssh/actors','team/game/hidden']) {
        await writeFile(join(root,dir,'hero.gd'),'');
    }
    await symlink(join(root,subtree),join(root,'team/demo/actors'));
    await Promise.all(Array.from({length:620},(_,i)=>mkdir(join(root,'archive',String(i)))));
    const matches=await desktopFiles(root,'locatePath','game/actors/hero.gd');
    assert.equal(matches?.truncated,true);
    assert.deepEqual(matches?.entries.map(x=>x.path),[join(root,subtree,'hero.gd')]);
    assert.deepEqual((await desktopFiles(root,'locatePath','actors/hero.gd'))?.entries.map(x=>x.path),
        [join(root,'other/actors','hero.gd'),join(root,subtree,'hero.gd')]);
    assert.deepEqual((await locateFile(root,'game/hidden/hero.gd',AbortSignal.timeout(3000),
        file=>file===join(root,'team/game/hidden'))).entries,[]);
    for (const invalid of ['../foo','a/../foo','.ssh/bar','a/.env','/usr/bin','a//foo','C:/folder','folder/build/app.exe'])
        await assert.rejects(desktopFiles(root,'locatePath',invalid));
});

test('chat link search bounds the combined results of concurrent scans', async t => {
    const root = await localFolder(t);
    await Promise.all(Array.from({length:105},async (_,i) => {
        const folder = join(root,String(i));
        await mkdir(folder);
        await writeFile(join(folder,'scene.png'),'');
    }));
    const scan = await desktopFiles(root,'locate','scene.png');
    assert.equal(scan?.entries.length,100);
    assert.equal(scan?.truncated,true);
});

test('a short chat link can reach a nested scene among many projects in a shared folder',async t=>{
    const root=await localFolder(t);
    for (let i=0;i<20;i++) {
        const project=join(root,'other-'+i);
        await mkdir(project);
        await Promise.all(Array.from({length:35},(_,j)=>mkdir(join(project,String(j)))));
    }
    const scene=join(root,'team','game','scenes');
    await mkdir(scene,{recursive:true});
    await writeFile(join(scene,'city.gd'),'');
    const scan=await desktopFiles(root,'locate','city.gd');
    assert.equal(scan?.truncated,true);
    assert.deepEqual(scan?.entries,[{name:'city.gd',kind:'file',path:join(scene,'city.gd')}]);
});

test('local Explorer lists, searches and creates entries only in the selected directory without overwriting', async t => {
    const root = await localFolder(t);
    await desktopFiles(root,'directory','Test folder');
    await desktopFiles(root,'directory','Test folder/lib');
    await desktopFiles(root,'file','Test folder/lib/Helpers.ts');
    const listing = await desktopFiles(root,'list','Test folder/lib');
    const file = join(root,'Test folder','lib','Helpers.ts');
    assert.deepEqual(listing?.entries,[{kind:'file',name:'Helpers.ts',path:file}]);
    assert.equal(await readFile(file,'utf8'),'');
    assert.deepEqual((await desktopFiles(root,'find','help'))?.entries,listing?.entries);
    await writeFile(file,'Original');
    await assert.rejects(desktopFiles(root,'file','Test folder/lib/Helpers.ts'),/già/);
    await assert.rejects(desktopFiles(root,'directory','Test folder/lib'),/già/);
    assert.equal(await readFile(file,'utf8'),'Original');
    await assert.rejects(desktopFiles(root,'file','missing/new.txt'));
    await assert.rejects(lstat(join(root,'missing')));
});

test('local Explorer shows names of protected paths and links but keeps their contents inaccessible', async t => {
    const root = await localFolder(t);
    const outside = await localFolder(t);
    await mkdir(join(root,'.ssh'));
    await writeFile(join(root,'.env'),'');
    await writeFile(join(root,'binary'),Buffer.from([1,0,1]));
    await symlink(outside,join(root,'link'),'junction');
    const listing = await desktopFiles(root,'list','');
    assert.equal(listing?.omitted,0);
    assert.deepEqual(listing?.entries.map(item => [item.name,item.restriction]),[
        ['.ssh','protected'],['.env','protected'],['binary',undefined],['link','symlink']
    ]);
    assert.deepEqual((await desktopFiles(root,'find','link'))?.entries,listing?.entries.filter(item=>item.name==='link'));
    assert.ok(!JSON.stringify(listing).includes(outside));
    await assert.rejects(desktopFiles(root,'open','binary'));
    await assert.rejects(desktopFiles(root,'remove','binary'));
    for (const relative of ['..','./invalid','a//b','/path','C:/Users/Test','C:\\Users\\Test','link/unsafe','.env','.ssh/unsafe','credentials','name:stream']) {
        await assert.rejects(desktopFiles(root,'file',relative));
        await assert.rejects(desktopFiles(root,'directory',relative));
        await assert.rejects(desktopFiles(root,'open',relative));
    }
    await assert.rejects(desktopFiles(root,'list','link'));
    await assert.rejects(lstat(join(outside,'unsafe')));
    await assert.rejects(desktopFiles(root,'list','', 'bad cursor'));
});

test('local Explorer pagination rejects a stale directory snapshot', async t => {
    const root = await localFolder(t);
    await Promise.all(Array.from({length:201},(_,i) => writeFile(join(root,'file-'+i),'')));
    const page = await desktopFiles(root,'list','');
    assert.equal(page?.entries.length,200);
    assert.ok(page?.nextCursor);
    assert.equal((await desktopFiles(root,'list','',page.nextCursor))?.entries.length,1);
    await desktopFiles(root,'file','new.txt');
    await assert.rejects(desktopFiles(root,'list','',page.nextCursor),/cambiata/);
});

test('explicit generated output lookup cannot enumerate protected files, links or journals',async t=>{
    const root=await localFolder(t);
    const dist=join(root,'app','dist');
    await mkdir(dist,{recursive:true});
    await writeFile(join(dist,'main.js'),'one');
    await symlink(dist,join(root,'dist'));
    await link(join(dist,'main.js'),join(dist,'copy.js'));
    assert.deepEqual((await desktopFiles(root,'locateOutput','dist/main.js'))?.entries,[]);
    await rm(join(dist,'copy.js'));
    assert.deepEqual((await desktopFiles(root,'locateOutput','dist/main.js'))?.entries.map(x=>x.path),[join(dist,'main.js')]);
    assert.deepEqual((await desktopFiles(root,'locate','main.js'))?.entries,[]);
    assert.deepEqual((await locateFile(root,'dist/main.js',AbortSignal.timeout(2000),p=>p===dist)).entries,[]);
    await assert.rejects(locateFile(root,'dist/main.js',AbortSignal.timeout(2000),()=>false,'exact'),{code:'PATH_BOUNDARY'});
    for (const name of ['dist/../id_rsa','dist/.ssh/id_rsa','dist/.env','build/private.key','build//main.js','dist/main.js:stream','dist/*']) {
        await assert.rejects(desktopFiles(root,'locateOutput',name));
    }
});
