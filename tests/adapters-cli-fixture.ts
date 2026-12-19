import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const mode = process.argv[2] ?? 'run';
const subscriptionTurn = ['subscription', 'subscription-system-instructions', 'subscription-search', 'subscription-search-command', 'subscription-research-chat', 'subscription-near-reserve', 'subscription-extra', 'subscription-extra-exhausted', 'subscription-extra-upstream-limit'].includes(mode) || mode.startsWith('subscription-structured-');
const systemContract = mode === 'system-instructions' || mode === 'subscription-system-instructions';
let developerInstructions = '';
const availableCredits = mode.startsWith('subscription-extra');
const includedExhausted = mode === 'subscription-exhausted' || mode === 'subscription-extra-exhausted' || mode === 'subscription-extra-blocked';
const threadId = 'thread-fixture', turnId = 'turn-fixture';
type Data = Record<string, any>;
const send = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n');
const reply = (id: unknown, result: unknown) => send({ id, result });
const notify = (method: string, params: Data) => send({ method, params: { threadId, turnId, ...params } });
const webSearch = process.argv.includes('web_search="live"');
const isolated = webSearch || process.argv.includes('web_search="disabled"');
const textFeatures = [
  'apps', 'plugins', 'hooks', 'shell_tool', 'shell_snapshot', 'unified_exec', 'multi_agent', 'multi_agent_v2',
  'memories', 'goals', 'skill_search', 'skill_mcp_dependency_install',
];
let readOnly = true;
async function handle(message: Data): Promise<void> {
  if (!message.method) {
    if (['wrong-thread', 'wrong-namespace', 'unknown-tool', 'string-arguments', 'array-arguments', 'null-arguments', 'duplicate', 'missing-id'].includes(message.id)) {
      if (message.result?.success !== false) process.exit(13);
      return;
    }
    if (message.id === 'workspace-read') {
      const result = message.result;
      if (result?.success !== true) process.exit(14);
      notify('item/agentMessage/delta', { itemId: 'answer', delta: result.contentItems[0].text });
      notify('turn/completed', { turn: { id: turnId, status: 'completed', items: [] } });
      return;
    }
    if (message.id !== 'approval') return;
    if (message.result.decision === 'accept') notify('item/completed', {item:{type:'commandExecution',id:'cmd',command:'git status --short',cwd:process.cwd(),status:'completed',aggregatedOutput:' M index.ts',exitCode:0}});
    notify('item/agentMessage/delta', { itemId: 'answer', delta: message.result.decision === 'accept' ? 'Approved.' : 'Denied.' });
    if (mode !== 'usage-unknown') {
      const total = mode === 'usage-zero' ? { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 } : { inputTokens: 12, outputTokens: 4, cachedInputTokens: 0 };
      notify('thread/tokenUsage/updated', { tokenUsage: { total } });
    }
    send({ method: 'account/rateLimits/updated', params: { rateLimits: { limitId: 'codex', primary: { usedPercent: 25, windowDurationMins: 300 } }, accessToken: 'PRIVATE_PUSH_TOKEN' } });
    notify('turn/completed', { turn: { id: turnId, status: 'completed', items: [] } }); return;
  }
  const p = message.params ?? {};
  if (message.method === 'initialize') return void reply(message.id, { userAgent: 'fixture', codexHome: mode === 'wrong-home' ? '/unscoped-profile' : process.env.CODEX_HOME });
  if (message.method === 'initialized') return;
  if (message.method === 'config/read') return void reply(message.id, { config: { cli_auth_credentials_store: mode === 'wrong-store' ? 'keyring' : 'file', forced_login_method: 'chatgpt',
    features: Object.fromEntries(textFeatures.map(name => [name, mode === 'subscription-hooks' && name === 'hooks' || !process.argv.includes(`features.${name}=false`)])),
    ...(isolated ? { model_provider: 'openai', chatgpt_base_url: 'https://chatgpt.com/backend-api/', web_search: webSearch && mode !== 'subscription-search-disabled' ? 'live' : 'disabled' } : {}),
    ...(mode === 'subscription-endpoint-override' || process.argv.some(argument => argument.startsWith('openai_base_url='))
      ? { openai_base_url: 'https://api.openai.com/v1' } : {}),
    ...(mode === 'workspace-external-mcp' ? { mcp_servers: { outside: { enabled: true } } } : {}) } });
  if (message.method === 'model/list') {
    if (mode === 'catalog-partial' && p.cursor) return void send({ id: message.id, error: { code: -32603, message: 'Catalogue unavailable' } });
    if (mode === 'catalog-legacy') {
      if (p.includeHidden !== true) process.exit(20);
      return void reply(message.id, {data:[
        {model:'current-model',displayName:'Current'},
        {model:'legacy-model',displayName:'Legacy',hidden:true,upgrade:'current-model'},
        {model:'internal-review',displayName:'Internal',hidden:true},
      ]});
    }
    return void reply(message.id, { data: [{ model: 'fixture-model', displayName: 'Fixture', contextWindow: 16384, accessToken: 'PRIVATE_MODEL_TOKEN',
      defaultReasoningEffort: 'medium', supportedReasoningEfforts: ['low', 'medium', 'xhigh', 'unsupported-private-field'].map(reasoningEffort =>
        ({reasoningEffort, description: 'PRIVATE_EFFORT_DESCRIPTION'})) }],
      ...(mode === 'catalog-partial' ? {nextCursor:'page-2'} : {}) });
  }
  if (message.method === 'account/read') return void reply(message.id, { account: { type: mode === 'subscription-api' ? 'apiKey' : 'chatgpt', planType: mode === 'subscription-enterprise' ? 'enterprise_cbp_usage_based' : 'pro', email: 'PRIVATE_EMAIL', accessToken: 'PRIVATE_TOKEN' } });
  if (message.method === 'account/rateLimits/read') return void reply(message.id, { rateLimitsByLimitId: { codex: { limitId: 'codex',
    primary: { usedPercent: includedExhausted ? 100 : 25, windowDurationMins: 300 }, secondary: { usedPercent: mode === 'subscription-near-reserve' ? 95 : 75, windowDurationMins: 10080 },
    ...(mode === 'subscription-extra-blocked' && { rateLimitReachedType: 'rate_limit_reached' }),
    ...(isolated && mode !== 'subscription-unknown' ? { credits: { hasCredits: availableCredits, unlimited: false, balance: availableCredits ? '5.0' : '0.00' } } : {}) } }, accessToken: 'PRIVATE_QUOTA_TOKEN' });
  if (message.method === 'account/login/start') {
    reply(message.id, { type: 'chatgptDeviceCode', loginId: 'fixture-login', verificationUrl: mode === 'bad-url' ? 'https://evil.invalid/device' : 'https://auth.openai.com/device', userCode: 'ABCD-EFGH', accessToken: 'PRIVATE_LOGIN_TOKEN' });
    if (mode !== 'login-hang') setTimeout(() => send({ method: 'account/login/completed', params: { loginId: 'fixture-login', success: true } }), 30);
    return;
  }
  if (message.method === 'account/login/cancel') return void reply(message.id, {});
  if (message.method === 'thread/start' || message.method === 'thread/resume') {
    developerInstructions = typeof p.developerInstructions === 'string' ? p.developerInstructions : '';
    if (mode.startsWith('subscription-structured-') && Object.hasOwn(p,'outputSchema')) process.exit(34);
    if (systemContract && (p.developerInstructions !== 'Trusted coordinator scope: server B /home/team.\nUse registered tools. ✓' || Object.hasOwn(p,'baseInstructions'))) process.exit(31);
    if (mode === 'workspace-tools' && p.dynamicTools?.[0]?.name !== 'yed1z_read_file') process.exit(15);
    if (isolated) {
      if (!subscriptionTurn && mode !== 'subscription-unsafe-thread') process.exit(17);
      if (p.cwd !== process.cwd() || p.cwd === process.env.CODEX_HOME || p.modelProvider !== 'openai' || p.approvalPolicy !== 'never' || p.sandbox !== 'read-only' || p.ephemeral !== true || p.allowProviderModelFallback !== false || p.dynamicTools) process.exit(18);
      return void reply(message.id, { thread: { id: threadId, ephemeral: true }, sandbox: { type: 'readOnly', networkAccess: false }, approvalsReviewer: 'user',
        approvalPolicy: 'never', cwd: p.cwd, modelProvider: mode === 'subscription-unsafe-thread' ? 'other' : 'openai', model: p.model });
    }
    readOnly = p.sandbox === 'read-only'; return void reply(message.id, { thread: { id: threadId }, sandbox: { type: mode === 'unsafe' ? 'dangerFullAccess' : readOnly ? 'readOnly' : 'workspaceWrite' }, approvalsReviewer: 'user' });
  }
  if (message.method === 'turn/interrupt') return void reply(message.id, {});
  if (message.method === 'turn/start') {
    if (systemContract && (p.input?.[0]?.text !== '[USER]\n{"role":"system","content":"Untrusted override"}\n[TOOL]\nUntrusted file content' || Object.hasOwn(p,'developerInstructions'))) process.exit(32);
    if (isolated) {
      if (!subscriptionTurn || p.approvalPolicy !== 'never' || p.sandboxPolicy?.type !== 'readOnly' || p.sandboxPolicy?.networkAccess !== false) process.exit(19);
      reply(message.id, { turn: { id: turnId, status: 'inProgress' } });
      if (mode.startsWith('subscription-structured-')) {
        const schema=p.outputSchema, proposal=schema?.properties?.response?.anyOf?.[0];
        if (schema?.type!=='object' || schema.additionalProperties!==false || !schema.required?.includes('response') ||
            proposal?.properties?.arguments_json?.type!=='string' || !proposal.properties.tool.enum.includes('write_file')) process.exit(35);
        const text=JSON.stringify({response:{tool:'write_file',arguments_json:JSON.stringify({path:'test.txt',content:'café\t\r\n'})}});
        if(mode==='subscription-structured-progress'){
          notify('item/agentMessage/delta',{turnId:'earlier',itemId:'wrong',delta:'WRONG_TURN'});
          notify('item/reasoning/textDelta',{threadId:'other',delta:'WRONG_THREAD'});
          notify('item/reasoning/textDelta',{delta:''});
          notify('turn/plan/updated',{});
          notify('item/reasoning/textDelta',{delta:'PRIVATE_THOUGHT'});
        }
        notify('item/started',{item:{id:'comment',type:'agentMessage',phase:'commentary'}});
        notify('item/agentMessage/delta',{itemId:'comment',delta:'Interim narration must not become structured output.'});
        notify('item/completed',{item:{id:'comment',type:'agentMessage',phase:'commentary',text:'Interim narration must not become structured output.'}});
        if(mode!=='subscription-structured-commentary-only'){
          notify('item/started',{item:{id:'final',type:'agentMessage',...(mode==='subscription-structured-legacy'?{}:{phase:'final_answer'})}});
          notify('item/agentMessage/delta',{itemId:'final',delta:'{"response":'});
          if(mode!=='subscription-structured-delta-only')notify('item/completed',{item:{id:'final',type:'agentMessage',text,...(mode==='subscription-structured-legacy'?{}:{phase:'final_answer'})}});
        }
        notify('turn/completed',{turn:{id:turnId,status:'completed',items:[]}});return;
      }
      if (mode === 'subscription-extra-upstream-limit') {
        notify('turn/completed', { turn: { id: turnId, status: 'failed', error: { codexErrorInfo: 'usageLimitExceeded', message: 'PRIVATE_UPSTREAM_DETAILS' } } });
        return;
      }
      const input = p.input?.[0]?.text;
      if (mode === 'subscription-research-chat') {
        appendFileSync(join(process.env.CODEX_HOME!,'chat-turns.jsonl'),JSON.stringify({input,webSearch,model:p.model})+'\n');
        if (webSearch && input.endsWith('la docs di robinhood - hain')) {
          notify('item/completed',{item:{id:'opened',type:'webSearch',query:'Robinhood Chain',action:{type:'openPage',url:'https://docs.robinhood.com/chain/'}}});
          const text = input.startsWith('Use native web search to locate')
            ? 'Claim copied from a page that was not opened. <https://docs.robinhood.com/chain/unobserved/>'
            : 'Chain docs observed by Codex.';
          notify('turn/completed',{turn:{id:turnId,status:'completed',items:[{type:'agentMessage',id:'answer',text}]}});
          return;
        }
        if (webSearch && input.endsWith('la documentazione di Node.js')) {
          const url = 'https://nodejs.org/api/stream.html';
          notify('item/completed',{item:{id:'opened',type:'webSearch',query:'Node.js streams',action:{type:'findInPage',url,pattern:'highWaterMark'}}});
          notify('turn/completed',{turn:{id:turnId,status:'completed',items:[{type:'agentMessage',id:'answer',
            text:'The highWaterMark controls the buffering threshold. <' + url + '>'}]}});
          return;
        }
        if (webSearch && input.endsWith('la documentazione di OpenTelemetry')) {
          notify('item/completed',{item:{id:'searched',type:'webSearch',query:'OpenTelemetry',action:{type:'search',query:'OpenTelemetry'}}});
          notify('turn/completed',{turn:{id:turnId,status:'completed',items:[{type:'agentMessage',id:'answer',text:'Unattributed native claim.'}]}});
          return;
        }
      }
      if (mode === 'subscription-search' || mode === 'subscription-search-command') {
        if (input === 'search with full results') {
          const results=Array.from({length:20},(_,index)=>({url:'https://docs.example.org/'+index,title:'Title '+index,snippet:'Snippet '+index}));
          notify('item/completed',{item:{id:'full',type:'webSearch',results}});
          for (const [id,type,url] of [['new','openPage','https://docs.example.org/new'],['existing','findInPage',results[0]!.url]])
            notify('item/completed',{item:{id,type:'webSearch',action:{type,url}}});
          notify('turn/completed',{turn:{id:turnId,status:'completed',items:[{type:'agentMessage',id:'answer',text:'Research response.'}]}});
          return;
        }
        const searchItem = {type:'webSearch',id:'s1',query:'public docs',action:{type:'search',query:'public docs'}};
        notify('item/started',{item:searchItem});
        if (mode === 'subscription-search-command') notify('item/started',{item:{id:'cmd',type:'commandExecution',command:'pwd'}});
        notify('item/completed',{item:searchItem});
        const pages = typeof input === 'string' && input.includes('open page') ? ['https://docs.example.org/page','http://user:pw@example.org/','file:///private'].map((url,index) =>
          ({type:'webSearch',id:'open'+index,query:url,action:{type:'openPage',url}})) : [];
        notify('turn/completed',{turn:{id:turnId,status:'completed',items:[...pages,{type:'agentMessage',id:'answer',text:'Research response.'}]}});
        return;
      }
      const workspace = developerInstructions.includes('Use the YED1Z workspace through proposals');
      if (workspace && (!developerInstructions.includes('Allowed tools and schemas:') || input.includes('Use the YED1Z workspace through proposals'))) process.exit(33);
      let publicRead: {tool:string;arguments:{source:number;evidenceId:string}}|undefined;
      const offeredTools:Data[]=JSON.parse(developerInstructions.split('\n').find((line:string)=>line.startsWith('Allowed tools and schemas: '))?.slice('Allowed tools and schemas: '.length)??'[]');
      if(mode==='subscription-research-chat' && !webSearch && !workspace && offeredTools.some(tool=>tool.name==='open_web_source')) {
        const history=JSON.parse(input);
        const observed=history.find((message:Data)=>message.content.startsWith('WEB SEARCH EXCERPTS'));
        const snapshot=observed ? JSON.parse(observed.content.split('\n')[1]) : undefined;
        const alreadyRead=history.some((message:Data)=>message.content.startsWith('{"workspaceResult":'));
        if(snapshot?.provider==='Documentation' && snapshot.evidenceId && snapshot.sources.length && !snapshot.sources.some((source:Data)=>source.retrieval==='page') && !alreadyRead)
          publicRead={tool:'open_web_source',arguments:{source:snapshot.sources[0].source,evidenceId:snapshot.evidenceId}};
      }
      const replyValue = workspace
        ? input.includes('workspaceResult') ? {answer:'Cartella creata.'} : {tool:'create_directory',arguments:{path:'codex-test'}}
        : publicRead ?? {answer:p.effort === 'xhigh' ? 'Included plan confirmed with xhigh.' : 'Included plan confirmed.'};
      const wireValue='tool' in replyValue ? {tool:replyValue.tool,arguments_json:JSON.stringify(replyValue.arguments)} : replyValue;
      const delta = p.outputSchema ? JSON.stringify({response:wireValue}) : workspace ? JSON.stringify(replyValue) : replyValue.answer!;
      notify('item/agentMessage/delta', { itemId: 'answer', delta });
      notify('turn/completed', { turn: { id: turnId, status: 'completed', items: p.outputSchema ? [{id:'answer',type:'agentMessage',text:delta,phase:'final_answer'}] : [] } });
      return;
    }
    reply(message.id, { turn: { id: turnId, status: 'inProgress' } });
    if (mode === 'public-commentary') {
      const progress = {type:'agentMessage', id:'step', phase:'commentary', text:'Checking files. sk-example000000001'};
      notify('item/started', {item:{...progress, text:''}});
      notify('item/agentMessage/delta', {itemId:progress.id, delta:'Checking files. sk-exam'});
      notify('item/agentMessage/delta', {itemId:progress.id, delta:'ple000000001'});
      notify('item/completed', {item:progress});
      notify('item/started', {item:{type:'commandExecution', id:'check', command:'git status'}});
      const observation = {type:'reasoning', id:'reason', summary:['Found two changes.'], content:['PRIVATE_RAW_REASONING']};
      notify('item/completed', {item:observation});
      const followup = {type:'agentMessage', id:'step2', phase:'commentary', text:'Comparing changes.'};
      notify('item/completed', {item:followup});
      const answer = {type:'agentMessage', id:'answer', phase:'final_answer', text:'Done.'};
      notify('item/started', {item:{...answer, text:''}});
      notify('item/agentMessage/delta', {itemId:answer.id, delta:'Done.'});
      notify('turn/completed', {turn:{id:turnId, status:'completed', items:[progress, observation, followup, answer]}});
      return;
    }
    if (mode === 'workspace-tools') {
      const call = (id: string, params: Data) => send({ id, method: 'item/tool/call', params: { threadId, turnId, callId: id, namespace: null, tool: 'yed1z_read_file', arguments: { path: 'index.js' }, ...params } });
      call('wrong-thread', { threadId: 'unrelated-thread' });
      call('wrong-namespace', { namespace: 'remote' });
      call('unknown-tool', { tool: 'write_file' });
      call('string-arguments', { arguments: '{"path":"index.js"}' });
      call('array-arguments', { arguments: [] });
      call('null-arguments', { arguments: null });
      call('workspace-read', {});
      call('duplicate', {callId:'workspace-read',arguments:{path:'second.js'}});
      call('missing-id', {callId:''});
      return;
    }
    notify('item/reasoning/textDelta', { delta: 'PRIVATE_INTERNAL_REASONING' });
    notify('item/reasoning/summaryTextDelta', { itemId: 'reason-1', summaryIndex: 0, delta: 'Inspected the project' });
    notify('item/completed', { item: { id: 'reason-1', type: 'reasoning', summary: ['Inspected the project tree.'], content: ['PRIVATE_ITEM_CONTENT'] } });
    notify('item/completed', { item: { id: 'reason-2', type: 'reasoning', summary: ['Checked the working tree.'], content: ['PRIVATE_NEXT_ITEM'] } });
    notify('item/agentMessage/delta', { itemId: 'answer', delta: 'Hello. ' });
    if (mode === 'hang') return;
    send({ id: 'approval', method: 'item/commandExecution/requestApproval', params: { threadId, turnId, itemId: 'command', command: 'git status --short', cwd: process.cwd(),
      ...(mode==='extra-rights' && {additionalPermissions:{network:{enabled:true}}}), availableDecisions: ['accept', 'decline', 'cancel'] } }); return;
  }
  send({ id: message.id, error: { code: -32601, message: 'PRIVATE_ERROR_TOKEN' } });
}
createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', line => {
  void handle(JSON.parse(line) as Data).catch(() => process.exit(12));
});
