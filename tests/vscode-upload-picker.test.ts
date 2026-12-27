import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { uploadPicker } from '../vscode/src/upload-picker.ts';
import { hasDraggedFiles, droppedFiles } from '../web/workbench/file-drop.ts';

function picker(t:test.TestContext, en=false) {
    const dom=new JSDOM('<main><button>Pick</button><input type="file"></main><div id="upload-status"></div><progress hidden></progress><ul></ul>',{runScripts:'outside-only'});
    t.after(()=>dom.window.close());
    const w=dom.window, d=w.document;
    const calls: {id:number;name:string;content:string}[]=[];
    const start=w.eval('('+uploadPicker.toString()+')');
    start({postMessage:(v:any)=>calls.push(v)},en,1024,w.eval('('+hasDraggedFiles.toString()+')'),w.eval('('+droppedFiles.toString()+')'));
    function drag(type:string,items:unknown[]) {
        const event=new w.Event(type,{bubbles:true,cancelable:true});
        const dataTransfer={types:[],items,files:[],dropEffect:'none'};
        Object.defineProperty(event,'dataTransfer',{value:dataTransfer});
        d.querySelector('button')!.dispatchEvent(event);
        return {effect:dataTransfer.dropEffect,prevented:event.defaultPrevented};
    }
    function answer(data:object) {
        w.dispatchEvent(new w.MessageEvent('message',{data}));
    }
    async function until(fn:()=>boolean) {
        const limit=Date.now()+3000;
        while(!fn() && Date.now()<limit) await new Promise(resolve=>setTimeout(resolve,5));
        assert.ok(fn());
    }
    return {d,w,calls,drag,answer,until,bar:d.querySelector('progress')!,button:d.querySelector('button')!,
        status:()=>d.getElementById('upload-status')!.textContent};
}

test('the native upload panel captures item-only drops before a child consumes the drag and counts confirmed files',async t=>{
    const f=picker(t);
    const items=['empty','binary'].map((name,i)=>({kind:'file',getAsFile:()=>new f.w.File(i?[new Uint8Array([0,255,42])]:[],name)}));
    for (const type of ['dragenter','dragover','drop']) f.button.addEventListener(type,e=>e.stopPropagation());
    assert.equal(f.drag('dragenter',items).prevented,true);
    assert.equal(f.drag('dragover',items).effect,'copy');
    assert.equal(f.drag('drop',items).prevented,true);
    items.length=0;
    await f.until(()=>f.calls.length===1);
    assert.equal(f.calls[0].content,'');
    assert.equal(f.bar.hidden,false);
    assert.equal(f.bar.position,-1);
    assert.match(f.status(),/1\/2.*empty.*conferma/);
    f.answer({id:9,ok:true,bytes:0});
    f.answer({id:1,ok:true,bytes:0});
    await f.until(()=>f.calls.length===2);
    assert.match(f.status(),/2\/2.*binary/);
    assert.equal(f.calls[1].content,'AP8q');
    f.answer({id:2,ok:true,bytes:3});
    await f.until(()=>!f.button.disabled);
    assert.equal(f.bar.position,1);
    assert.match(f.status(),/File caricati 2\/2/);
});

test('native chooser progress awaits the matching receipt, rejects folders and stops on an unconfirmed drop',async t=>{
    const f=picker(t,true);
    const input=f.d.querySelector('input')!;
    const file=new f.w.File(['bytes'],'item.txt');
    Object.defineProperty(input,'files',{value:[file]});
    input.dispatchEvent(new f.w.Event('change'));
    await f.until(()=>f.calls.length===1);
    assert.equal(f.bar.position,-1);
    f.answer({id:1,ok:true,bytes:5});
    await f.until(()=>!f.button.disabled);
    assert.match(f.status(),/Files uploaded 1\/1/);
    f.drag('drop',[{kind:'file',webkitGetAsEntry:()=>({isDirectory:true})}]);
    assert.match(f.status(),/without folders/);
    f.drag('drop',[file,file,file].map(v=>({kind:'file',getAsFile:()=>v})));
    await f.until(()=>f.calls.length===2);
    f.answer({id:2,ok:false,conflict:true,error:'Existing file'});
    await f.until(()=>f.calls.length===3);
    f.answer({id:1,ok:true,bytes:5});
    f.answer({id:3,ok:false});
    await f.until(()=>!f.button.disabled);
    assert.equal(f.calls.length,3);
    assert.match(f.status(),/0\/3.*not confirmed/);
    assert.equal(f.bar.value,0);
});
