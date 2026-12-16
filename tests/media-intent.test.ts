import assert from 'node:assert/strict';
import test from 'node:test';
import type { MediaType } from '../src/media-contracts.ts';
import { classifyRequest } from '../src/shared/intent.ts';

test('a medium mentioned as part of a workspace deliverable does not change Auto routing',()=>{
  for (const text of [
    'Crea un gioco con immagini di animali',
    'Crea un gioco con texture realistiche',
    'Crea una presentazione con immagini di gatti',
    'Crea una galleria di immagini in React',
    'Crea un visualizzatore di immagini',
    'Crea un logo e un sito web',
    'Crea una procedura che modifica le immagini',
    'Crea un video player',
    'Modifica il video player',
    'Create an image gallery in React',
    'Create an image viewer',
    'Create a script to generate an image',
    'Crea una foto e poi salva un file in cartella',
    'Genera il file output.png',
    'Generate an image in the project',
    'Crea un logo nel workspace',
  ]) {
    const previous = classifyRequest(text,{mode:'auto'});
    assert.equal(previous.mode,'mission',text);
    for (const media of [true,['image.generate'] as MediaType[]]) {
      assert.deepEqual(classifyRequest(text,{mode:'auto',media}),previous,text);
      assert.equal(classifyRequest(text,{mode:'chat',media}).mediaRequest,undefined,text);
    }
  }
});

test('a website, app or game can describe the intended use of an in-chat asset',()=>{
  const cases: [string,MediaType][] = [
    ['Genera un’icona originale di un cristallo azzurro su fondo uniforme con seed 42','image.generate'],
    ['Crea una icona PNG','image.generate'],
    ['Crea un logo per il mio sito','image.generate'],
    ['Crea un logo per la mia app','image.generate'],
    ['Genera la foto di un sito archeologico','image.generate'],
    ['Create an icon for my game','image.generate'],
    ['Create a logo for our website','image.generate'],
    ['Crea uno sprite per il gioco','image.generate'],
    ['Modifica questa immagine per il sito','image.edit'],
    ['Crea una texture di pietra per il gioco','image.texture'],
    ['Genera un video per la mia app','video.generate'],
    ['Trasforma questa immagine in un modello 3D','mesh.from_image'],
    ['Convert this image to a 3D model','mesh.from_image'],
    ['Aggiungi un rig al modello 3D dell’ultimo messaggio','rig.auto'],
    ['Add a rig to the last 3D model','rig.auto'],
  ];
  for (const [text,type] of cases) {
    for (const media of [true,[type]]) {
      const intent=classifyRequest(text,{mode:'auto',media});
      assert.equal(intent.mode,'chat',text);
      assert.equal(intent.mediaRequest,type,text);
    }
    assert.equal(classifyRequest(text,{media:false}).mediaRequest,undefined,text);
    assert.equal(classifyRequest(text,{media:true,mode:'mission'}).mode,'mission',text);
  }
});

test('a selected generator never converts a question or an example into a generation request',()=>{
  for (const text of ['Come si genera un’icona?', 'Crea un esempio di logo', 'Create an example of a texture', 'Come si aggiunge il rig?'])
    assert.equal(classifyRequest(text,{media:['image.generate']}).mediaRequest,undefined,text);
  for (const text of ['Quali modelli ho a disposizione?', 'Che modelli hai a disposizione?', 'Quali modelli posso usare?', 'What models can I use?']) {
    for (const mode of ['auto','chat'] as const) {
      assert.equal(classifyRequest(text,{mode,media:['image.generate']}).service,'models',text);
      assert.equal(classifyRequest(text,{mode}).service,'models',text);
    }
  }
  assert.equal(classifyRequest('Quali modelli posso usare per il rigging?',{media:true}).service,undefined);
});

test('two game asset paths stay in chat while an additional game remains a mission',()=>{
  const options = {mode:'auto' as const,workspaceTools:true,media:true,serverConversation:true};
  for (const request of [
    'Genera un logo e un modello 3D e salvali nei file game/assets/logo.png e game/assets/mesh.glb.',
    'Generate two images and save them in game/one.png and game/two.png',
  ]) {
    const intent = classifyRequest(request,options);
    assert.equal(intent.mode,'chat');
    assert.equal(intent.mediaRequest,undefined);
    assert.equal(classifyRequest(request,{...options,mode:'mission'}).mode,'mission');
  }
  assert.equal(classifyRequest('Crea un logo e un gioco nel progetto',options).mode,'mission');
});
