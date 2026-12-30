import {zipEntries} from '../../../src/thread-deliveries.ts';
import {hash} from '../../../src/util.ts';
import {fitRig} from '../rig.ts';
import {readScene} from '../read.ts';
import {ensure} from '../types.ts';
import {editorFiles} from './editor.ts';
import {runtimeFiles} from './runtime.ts';

const MiB=2**20;
const prop='SourceArt/asset.glb',actor='SourceArt/character.glb';
const canonical=(path:string)=>path.length<=190&&path.split('/').every(part=>
    /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part)&&!part.endsWith('.')&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part));
const archive=(files:Map<string,Buffer>)=>Buffer.concat(zipEntries(
    Array.from(files,([archivePath,bytes])=>({archivePath,bytes}))).chunks);

function inspect(data:Buffer,rigged:boolean){
    const {report,clips}=readScene(data);
    const doc=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
    ensure(doc.asset.generator==='YED1Z Studio 3D'&&doc.scenes.length===1&&doc.scene===0&&
        Object.keys(doc).every(key=>['asset','scene','scenes','nodes','meshes','materials','accessors','buffers','bufferViews',
            'images','textures',...(rigged?['skins','animations']:[])].includes(key)),'Expected Studio source art');
    ensure(report.triangles>0&&report.triangles<=24000&&!!report.skinned===rigged,'Invalid source geometry');
    if(rigged){
        const bones=fitRig(1.814).bones;
        ensure(doc.skins.length===1&&report.bones===bones.length&&doc.meshes.length===1&&doc.nodes.length===bones.length+1&&
            bones.every((bone,i)=>doc.nodes[i].name===bone.name&&doc.skins[0].joints[i]===i)&&
            clips.length>=4&&clips.every((c,i)=>c.tracks.length&&c.name===(['Idle','Walk','Turn','Reach'][i]??'Retarget'+(i-3))),
            'Expected the Studio skeleton and motion tracks');
    }
    return {triangles:report.triangles,bones:report.bones,animations:clips.map(c=>c.name)};
}

const readme=`# Yed1z Harbor • Unreal Engine 5.8

This archive contains a source project for a trusted local workstation. The editor plugin
is part of this project. No bridge, network listener or marketplace installation is required.
Unreal Editor, engine content, SDKs and a native C++ toolchain are supplied separately.

1. Check the original ZIP digest against your authenticated Studio revision. Verify and
   extract with the matching YED1Z offline operator in a fresh directory. Review the
   C++ sources and build rules before allowing native code to run.
2. Build Yed1zHarborEditor for Development using the engine's Build script.
3. Run UnrealEditor-Cmd with the absolute .uproject path and -run=Yed1zImport
   -unattended -nop4 -nosplash. Require success and Saved/Yed1z/Import.json.
4. Open /Game/Yed1z/Maps/Harbor, inspect materials, skeleton, animations and sequence,
   then test in Play In Editor. Use the accompanying UNREAL-BUILD guide for automation,
   packaging, playback checks and rendering.

The source manifest records the inputs and files before native compilation. No .uasset,
cooked map, executable, engine license or successful playtest is implied.
`;

export function unrealFiles(asset:Buffer,character:Buffer):Map<string,Buffer>{
    ensure(asset.length+character.length<=8*MiB,'Source art exceeds the Unreal budget');
    const art={prop:inspect(asset,false),character:inspect(character,true)};
    ensure(art.prop.triangles+art.character.triangles<=24000,'Combined triangle budget exceeded');
    const files=new Map<string,Buffer>(),seen=new Set<string>();
    function add(path:string,bytes:Buffer){
        ensure(canonical(path)&&!seen.has(path.toLowerCase())&&bytes.length>0&&files.size<200,'Invalid Unreal project entry');
        seen.add(path.toLowerCase());files.set(path,bytes);
    }
    for(const group of [runtimeFiles(),editorFiles()])for(const [path,source] of Object.entries(group))add(path,Buffer.from(source));
    add(prop,asset);add(actor,character);add('README.md',Buffer.from(readme));
    const inventory=Array.from(files,([path,data])=>({path,bytes:data.length,sha256:hash(data)}));
    add('Yed1zStudio.json',Buffer.from(JSON.stringify({version:1,engine:'5.8',project:'Yed1zHarbor.uproject',
        status:'source-generated',nativeValidation:'pending',art,files:inventory},null,2)+'\n'));
    return files;
}
export function unrealZip(asset:Buffer,character:Buffer){
    const bytes=archive(unrealFiles(asset,character));
    ensure(bytes.length<=16*MiB,'Project exceeds the Unreal budget');
    return bytes;
}

/** Never extract ZIP paths. Read two bounded data slots, regenerate all native code
 * and compare even the central directory and end record before returning a file map.
 * A separate trusted digest is required for origin and approval of the source art. */
export function verifyUnrealZip(bytes:Buffer):Map<string,Buffer>{
    ensure(bytes.length<=16*MiB,'Oversized Unreal archive');
    const inputs=new Map<string,Buffer>(),seen=new Set<string>();
    for(let i=0;i+30<=bytes.length&&bytes.readUInt32LE(i)===0x04034b50;){
        const n=bytes.readUInt32LE(i+18),start=i+30+bytes.readUInt16LE(i+26),end=start+n;
        ensure(seen.size<200&&end<=bytes.length&&bytes.readUInt16LE(i+8)===0&&bytes.readUInt16LE(i+28)===0&&
            n===bytes.readUInt32LE(i+22),'Invalid Unreal archive');
        const name=bytes.toString('latin1',i+30,start);
        ensure(canonical(name)&&!seen.has(name.toLowerCase()),'Unexpected project path');
        seen.add(name.toLowerCase());
        if(name===prop||name===actor)inputs.set(name,Buffer.from(bytes.subarray(start,end)));
        i=end;
    }
    const a=inputs.get(prop),c=inputs.get(actor);
    ensure(a&&c,'Missing Unreal source art');
    const files=unrealFiles(a,c);
    ensure(archive(files).equals(bytes),'Unrecognized Unreal project or version');
    return files;
}
