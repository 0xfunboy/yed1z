import assert from 'node:assert/strict';
import test from 'node:test';
import {tripoForeground} from '../ops/media/tripo-input.ts';

const sand=[252,244,221,255],blue=[20,83,187,255],shade=[165,150,132,255];
const offset=(x:number,y:number)=>(y*64+x)*4;
function frame(background=sand) {
    const data=new Uint8Array(64*64*4);
    function fill(x:number,y:number,w:number,h:number,color:number[]) {
        for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) data.set(color,offset(i,j));
    }
    fill(0,0,64,64,background);
    return {data,fill,alpha:(x:number,y:number)=>data[offset(x,y)+3],prepare:()=>tripoForeground(data,64,64)};
}

test('a near-uniform matte and a lateral cast shadow clear without affecting enclosed highlights',()=>{
    const {fill,alpha,prepare,data}=frame();
    for(let i=0;i<64;i+=2) fill(i,0,1,1,[250,244,222,255]);
    fill(20,10,20,44,blue);
    fill(40,45,10,8,shade);
    fill(26,21,6,6,sand);
    fill(23,39,9,7,shade);
    const repeat=data.slice();
    const bounds=prepare();
    assert.deepEqual(bounds,{left:20,top:10,width:20,height:44});
    assert.equal(alpha(4,4),0);
    assert.equal(alpha(45,50),0);
    assert.equal(alpha(27,24),255);
    assert.equal(alpha(24,43),255);
    assert.deepEqual(tripoForeground(repeat,64,64),bounds);
    assert.deepEqual(data,repeat);
});

test('faint patterns, two separate objects, busy borders and already neutral scenes keep their original pixels',()=>{
    for (const kind of ['faint','multiple','complex','touching','neutral','blank']) {
        const {fill,data,prepare}=frame(kind==='neutral'?[127,127,127,255]:sand);
        if (kind!=='blank') fill(20,10,20,44,kind==='faint'?[230,225,199,255]:blue);
        if (kind==='multiple') fill(45,20,10,22,blue);
        if (kind==='complex') fill(0,0,64,3,blue);
        if (kind==='touching') fill(28,0,1,10,blue);
        const original=data.slice();
        assert.equal(prepare(),undefined,kind);
        assert.deepEqual(data,original,kind);
    }
});

test('an existing alpha mask is authoritative, including semitransparent and ivory details',()=>{
    const {data,fill,prepare}=frame([0,0,0,0]);
    assert.throws(prepare,/visible object/);
    fill(14,15,28,30,sand);
    fill(33,38,20,10,[172,145,128,112]);
    const original=data.slice();
    assert.deepEqual(prepare(),{left:14,top:15,width:39,height:33});
    assert.deepEqual(data,original);
    assert.throws(()=>tripoForeground(data,16,16),/framing buffer/);
});

test('a matching patch on a neutral object or at the upper edge is preserved',()=>{
    for(const [color,y] of [[[45,45,45,255],45],[blue,10]] as const) {
        const {fill,alpha,prepare}=frame();
        fill(20,10,20,44,[...color]); fill(40,y,10,8,shade);
        assert.deepEqual(prepare(),{left:20,top:10,width:30,height:44});
        assert.equal(alpha(45,y),255);
        assert.equal(alpha(60,60),0);
    }
});
