import { createInterface } from 'node:readline';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const mode = process.argv[2] ?? 'models';
const geminiDirectory = process.argv[process.argv.indexOf('--gemini-dir') + 1];
const send = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n');
const choices = ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'claude-test', 'no-window'];
const currentOptions = (currentValue: string) => [{id:'model',type:'select',currentValue,
  options:choices.map(value => ({value, name:value}))}];
const update = (row: unknown, sessionId='inspection-session') =>
  send({jsonrpc:'2.0',method:'session/update',params:{sessionId,update:row}});
let lastWindow = 0;
const notifyWindow = (id: string) => {
  const size = id === 'claude-test' ? 200_000 : 1_048_576;
  update({sessionUpdate:'usage_update',size:77777,used:0},'another-session');
  update({sessionUpdate:'usage_update',size:99999,used:300});
  if (id === 'no-window') return;
  if (size !== lastWindow) update({sessionUpdate:'usage_update',size,used:0});
  lastWindow = size;
};
if (process.argv.includes('--login')) {
  if (mode !== 'profile-file') process.exit(2);
  process.stdout.write('Open this link in a browser to log in with Google:\nhttps://accounts.google.com/o/oauth2/v2/auth?response_type=code&state=fixture&redirect_uri=https%3A%2F%2Fexample.test%2Fdone\nThen paste the authorization code:\n');
  createInterface({input:process.stdin}).once('line',value=>{
    if (value!=='valid-fixture-code') process.exit(3);
    writeFileSync(path.join(geminiDirectory,'fixture-signed-in'),'ok');
    process.exit(0);
  });
} else createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', line => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') {
    if (message.params.clientCapabilities.terminal !== false || message.params.clientCapabilities.fs.writeTextFile !== false) process.exit(21);
    send({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: mode === 'wrong-version' ? 9 : 1, authMethods: [{ id: 'oauth-personal', name: 'Google', accessToken: 'PRIVATE_AUTH_TOKEN' }], agentCapabilities: {} } });
  } else if (message.method === 'session/new') {
    if (message.params.mcpServers.length !== 0) process.exit(22);
    const hasProfile = mode !== 'profile-file' || (path.isAbsolute(geminiDirectory) && existsSync(path.join(geminiDirectory, 'fixture-signed-in')));
    if (mode === 'unauthenticated' || !hasProfile) send({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: 'Authentication required PRIVATE_ERROR_TOKEN' } });
    else if (mode === 'empty-selector') send({jsonrpc:'2.0', id:message.id, result:{sessionId:'inspection-session',
      configOptions:[{id:'model',type:'select',options:[]}], models:{availableModels:[{modelId:'stale-legacy-model',name:'Stale legacy model'}]}
    }});
    else if (mode === 'session-windows') {
      send({jsonrpc:'2.0',id:message.id,result:{sessionId:'inspection-session',configOptions:currentOptions(choices[0])}});
      notifyWindow(choices[0]);
    }
    else if (mode === 'team-catalog') {
      const current = existsSync(path.join(geminiDirectory, 'fixture-carbon')) ? 'gemini-4-carbon' : 'gemini-4-hydrogen';
      const models = ['gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-neon'].map(value => ({ value, name: value }));
      const levels = (current.endsWith('carbon') ? ['low','high'] : ['low','medium','high','xhigh','unsupported-private-field']).map(value => ({ value, name: value }));
      send({ jsonrpc: '2.0', id: message.id, result: { sessionId: 'inspection-session', configOptions: [
        { id: 'model', type: 'select', currentValue: current, options: [{name:'Gemini', options:models}] },
        { id: 'effort', category: 'thought_level', type: 'select', currentValue: 'high', options: levels },
        { id: 'context', category: 'model_config', type: 'select', options: [{value: 'fake-model', name: 'Never offered'}] },
      ], models: { availableModels: [
        {modelId:'gemini-4-neon-medium',name:'Gemini 4 Neon (Medium)'},
        {modelId:'gemini-4-neon-max',name:'Gemini 4 Neon (Max)'},
        {modelId:'not-in-modern-catalogue-high',name:'Stale model'}
      ] } } });
    }
    else send({ jsonrpc: '2.0', id: message.id, result: { sessionId: 'inspection-session', ...(mode === 'no-models' ? {} : mode === 'legacy-models' ? { models: { availableModels: [{ modelId: 'observed-legacy-model', name: 'Observed legacy' }] } } : { configOptions: [{ id: 'model', category: 'model', type: 'select', options: [{ name: 'Fixture group', options: [{ value: 'observed-fixture-model', name: 'Observed ACP model', accessToken: 'PRIVATE_MODEL_TOKEN' }] }] }] }), accessToken: 'PRIVATE_SESSION_TOKEN' } });
  } else if (message.method === 'session/set_config_option' && mode === 'session-windows') {
    const current = message.params.value as string;
    if (!choices.includes(current)) process.exit(24);
    const configOptions = currentOptions(current);
    writeFileSync(path.join(geminiDirectory,'fixture-selector'),current);
    send({jsonrpc:'2.0',id:message.id,result:{configOptions}});
    update({sessionUpdate:'usage_update',size:999999,used:0}); // prior selection, not confirmed
    update({sessionUpdate:'config_option_update',configOptions});
    setTimeout(() => notifyWindow(current),5);
  } else if (message.method === 'session/set_config_option' && mode === 'team-catalog') {
    const current = message.params.value as string;
    const levels = (current.endsWith('carbon') ? ['low','high'] : ['low','medium','high','xhigh']).map(value => ({ value, name: value }));
    send({ jsonrpc: '2.0', id: message.id, result: { configOptions: [
      { id: 'model', category: 'model', type: 'select', currentValue: current, options: [{value:current,name:current}] },
      ...(current.endsWith('neon') ? [] : [{ id: 'effort', category: 'thought_level', type: 'select', options: levels }]),
    ] } });
  } else if (message.method === 'session/prompt' || message.method === 'authenticate') process.exit(23);
  else send({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unsupported' } });
});
