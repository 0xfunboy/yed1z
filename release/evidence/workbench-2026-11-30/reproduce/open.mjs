import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [runtime, configSource, state, credential]=process.argv.slice(2);
const {Application}=await import(runtime);
const {loadConfig}=await import(configSource);
const app=new Application({directory:state,config:loadConfig(state+'/config.json')});
try {
 const user=app.store.authenticate(readFileSync(credential,'utf8').trim(),'key');
 assert.equal(user?.role,'admin');
 const data=app.bootstrap(user,true);
 assert.equal(data.workbenchFeatures.personalPicker,true);
 assert.equal(data.conversations.some(c=>c.messages.length),false);
 assert.equal(app.store.db.prepare('pragma quick_check').get().quick_check,'ok');
 const counts=Object.fromEntries(['user','account','project','conversation','run','evidence','artifact'].map(k=>[k,app.store.db.prepare('select count(*) as n from entities where kind=?').get(k).n]));
 assert.ok(counts.user>0&&counts.conversation>0&&counts.run>0);
 assert.equal(app.server.listening,false);
 console.log(JSON.stringify({version:data.version,counts,visibleModels:data.models.length,visibleProjects:data.projects.length,privateHistoryIndex:data.conversations.length,authenticated:true,databaseIntegrity:'ok',openedNetworkListeners:false}));
} finally {app.store.close()}
