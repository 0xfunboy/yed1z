import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseShot,digest,inputFile} from '../ops/studioshot/contract.ts';
import {compose} from '../ops/studioshot/composite.ts';
import {place,tracker} from '../ops/studioshot/effects.ts';
import {view} from '../ops/studioshot/proxy.ts';
import {exr} from '../ops/studioshot/exr.ts';

const payload={version:1,task:'shot',width:256,height:256};
const pixelCount=256**2;

test('Studio shots reject unknown commands, hidden paths, unbounded timing and inconsistent cuts',()=>{
    for(const invalid of [{source:'../secret.png'},{source:'https://remote/file.png'},{source:'a.mp4\n'},
        {source:'file.txt'},{source:'a.png',startFrame:1},{startFrame:-1},{width:511},{height:721},{frames:241},
        {fps:60},{fps:24},{frames:null},{opacity:2},{version:2},{task:'edit'},{cuts:[]},
        {cuts:[{source:'a.mp4',frames:24}],frames:25},{cuts:new Array(9).fill({source:'a.mp4',frames:3})},
        {foreground:'none',mask:'mask.png'},{overlay:'a.png',foreground:'leaf'},{track:{x:4,y:3}},
        {camera:'pan',source:'take.mp4',track:{x:40,y:40},overlay:'sign.png'},{effectStart:7,effectEnd:7},
        {maxBytes:1},{maxBytes:1024**3},{key:{rgb:'blue'}},{cmd:'render'}]){
        assert.throws(()=>parseShot({...payload,...invalid}));
    }
    const cut=parseShot({...payload,startFrame:0,cuts:[{source:'take.mp4',frames:60},{source:'b.png',frames:60}]});
    assert.equal(cut.frames,120);
    const dir=mkdtempSync(join(tmpdir(),'shot-files-'));
    try{
        writeFileSync(join(dir,'photo.png'),'blob');
        symlinkSync(join(dir,'photo.png'),join(dir,'copy.png'));
        assert.throws(()=>inputFile(dir,'copy.png'));
        assert.throws(()=>inputFile(dir,'photo.png',3));
        assert.throws(()=>inputFile(dir,'../photo.png'));
    }finally{rmSync(dir,{recursive:true,force:true})}
});

test('The original perspective scene seeks by frame and preserves its EXR master across renders',()=>{
    const s=parseShot(payload),at48=compose(s,48,{});
    const last=compose(s,95,{}),first=compose(s,0,{});
    assert.equal(first.coverage,0);assert.equal(last.coverage,0);
    assert.ok(at48.coverage>1000);
    assert.ok(view(s,95).z<view(s,0).z);
    assert.notEqual(digest(first.output),digest(last.output));
    assert.deepEqual(compose(s,48,{}).output,at48.output);
    const bytes=exr(s.width,s.height,at48.planes);
    assert.equal(bytes.readUInt32LE(0),20000630);
    assert.deepEqual(bytes,exr(s.width,s.height,compose(s,48,{}).planes));
});

test('Linear, premultiplied composition preserves masked pixels, depth ordering and effect boundaries',()=>{
    const s=parseShot({...payload,task:'vfx',source:'still.png',overlay:'overlay.png',effectStart:4,effectEnd:6,
        depth:'z.png',mask:'matte.png',opacity:.5});
    const image=Buffer.alloc(4*pixelCount,Buffer.from([0,0,0,255]));
    const overlay=Buffer.alloc(image.length,Buffer.from([255,0,0,255]));
    const matte=Buffer.alloc(image.length,255),depth=Buffer.alloc(image.length);
    matte.fill(0,0,4);depth.fill(255,4,8);
    const layers={image,overlay,matte,depth};
    assert.equal(compose(s,3,layers).coverage,0);
    const result=compose(s,4,layers);
    assert.equal(result.coverage,pixelCount-2);
    assert.deepEqual([...result.output.subarray(0,9)],[0,0,0,0,0,0,188,0,0]);
    assert.equal(result.planes[4][2],32768);
    assert.equal(result.planes[7][2],32768);
    assert.equal(compose(s,6,layers).coverage,0);
});

test('A bounded local track moves a keyed layer, preserves the original and refuses a lost point',()=>{
    const s=parseShot({...payload,task:'vfx',source:'take.mp4',overlay:'leaf.png',
        key:{rgb:'#00ff00'},track:{x:55,y:93,radius:8}});
    function plate(x:number,y:number){
        const image=Buffer.alloc(pixelCount*4);
        for(let v=-8;v<=8;v++)for(let u=-8;u<=8;u++){
            const start=((y+v)*s.width+x+u)*4;
            image.fill((u*53+v*67+u*v*19)&255,start,start+3);
        }
        return image;
    }
    const follow=tracker(s)!;
    assert.equal(follow(plate(55,93)).meanError,0);
    const position=follow(plate(59,90));
    assert.deepEqual(position,{x:59,y:90,dx:4,dy:-3,meanError:0});
    const pixels=Buffer.alloc(pixelCount*4,Buffer.from([0,255,0,255]));
    const start=(93*256+55)*4;
    pixels.set([255,0,0,255],start);
    const layer=place(pixels,s,position,s.key);
    const dest=(90*256+59)*4;
    assert.deepEqual([...layer.subarray(dest,dest+4)],[255,0,0,255]);
    assert.equal(layer[start+3],0);
    assert.equal(pixels[start+3],255);
    assert.throws(()=>follow(Buffer.alloc(pixelCount*4)),/Lost/);
    assert.throws(()=>tracker(s)!(Buffer.alloc(pixelCount*4)),/detail/);
});
