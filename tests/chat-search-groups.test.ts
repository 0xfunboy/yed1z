import assert from 'node:assert/strict';
import test from 'node:test';
import type { Evidence } from '../src/contracts.ts';
import type { WebResearch } from '../src/shared/web-research.ts';
import { FixtureApi, now, runFixture, setup } from './fixtures/control-room.ts';

const first: WebResearch = {
  query:'network status', provider:'Codex', observedAt:'2026-03-01T10:00:00Z', summary:'Initial summary.',
  sources:[{title:'Status',url:'https://status.example/',excerpt:'Search result'}]
};
const next: WebResearch = {
  query:'release dates', provider:'Brave', observedAt:'2026-03-01T10:01:00Z',
  sources:[{title:'Changelog',url:'https://news.example/',excerpt:'Release notes'},
    {title:'Updates',url:'https://news.example/blog',excerpt:'New features'}]
};

for (const mode of ['chat','mission'] as const) test(`${mode} keeps independent web searches and their page reads together across refreshes`, async t => {
  const api = new FixtureApi(), run = runFixture('executing');
  run.mode = mode;
  api.state.runs.push(run);
  const answer = api.state.conversations[0]!.messages[1]!;
  Object.assign(answer, {runId:run.id,status:'streaming',text:'Researching…'});
  const receipt = (id: string, title: string, research: WebResearch, extra = {}): Evidence => ({
    id, title, runId:run.id, projectId:run.projectId, kind:'tool', ok:true, output:'Not a web result',
    createdAt:research.observedAt, details:{webResearch:research,...extra}
  });
  const a = receipt('a','Ricerca sul web',first);
  run.webResearch = {...first,evidenceId:a.id};
  run.webQuery = first.query;
  api.state.evidence.push(a);
  const {root,app,setLanguage} = await setup(t,api);
  const panels = () => [...root.querySelectorAll<HTMLDetailsElement>('.message-web-sources')];
  const queries = () => panels().map(panel=>panel.querySelector('summary + .web-source-query-box .web-source-query')?.textContent);
  assert.deepEqual(queries(),[first.query]);
  assert.equal(panels()[0]!.open,false);
  assert.doesNotMatch(panels()[0]!.querySelector('summary')!.textContent!,/network status/);
  assert.equal(panels()[0]!.querySelector('.web-source-query-box .web-results-label')?.textContent,'Testo della ricerca');
  const heading = panels()[0]!.querySelector('summary')!;
  heading.click();
  heading.focus();

  // The tool wrapper and an out-of-order page completion belong to the first search.
  const wrapper = receipt('wrapped','search_web',run.webResearch);
  const opened = receipt('read','open_web_source',{...first,evidenceId:a.id,observedAt:'2026-03-01T10:02:00Z',
    sources:[{...first.sources[0]!,excerpt:'Observed details',retrieval:'page'}]},
    {searchEvidenceId:wrapper.id,sourceEvidenceId:wrapper.id});
  const b = receipt('b','Ricerca sul web',next);
  api.state.evidence.unshift(opened,b,wrapper,
    {...a,id:'foreign',runId:'other'}, {...a,id:'wrong-project', projectId:'elsewhere'},
    {...a,id:'failed',ok:false}, {...a,id:'other-tool',title:'read_file'},
    {...a,id:'bad',details:{webResearch:{...first,sources:[null]}}});
  run.webQuery = next.query;
  run.webResearch = {...next,evidenceId:b.id};
  await app.refresh();
  assert.deepEqual(queries(),[first.query,next.query]);
  const [before,after] = panels();
  assert.notEqual(before.dataset.traceKey,after.dataset.traceKey);
  assert.equal(before.open,true);
  assert.equal(root.ownerDocument.activeElement,before.querySelector('summary'));
  assert.equal(after.open,false);
  assert.equal(before.querySelector('summary time')?.getAttribute('datetime'),first.observedAt);
  assert.equal(before.querySelector('.web-source-overview')?.textContent,'Ricerca 1 di 2 | 1 fonte | Codex');
  assert.equal(before.querySelector('.web-provider-summary p')?.textContent,first.summary);
  assert.equal(before.querySelector('.web-source-excerpt')?.textContent,'Observed details');
  assert.match(before.querySelector('.web-source-origin')!.textContent!,/Pagina consultata/);
  assert.equal(after.querySelector('.web-source-overview')?.textContent,'Ricerca 2 di 2 | 2 fonti | Brave');
  assert.equal(after.querySelector('.web-source-provider')?.textContent,'Brave');
  assert.doesNotMatch(after.textContent!,/Not a web result|Observed details|Initial summary/);
  assert.equal(a.details!.webResearch,first);
  assert.equal(first.sources[0]!.excerpt,'Search result');

  const repeat = {...first,observedAt:'2026-03-01T10:03:00Z',summary:'Latest summary.',sources:[]};
  const c = receipt('repeat','Ricerca sul web',repeat);
  api.state.evidence.unshift(c);
  run.webQuery = repeat.query;
  run.webResearch = {...repeat,evidenceId:c.id};
  run.status = 'succeeded';
  Object.assign(answer,{status:'complete',text:'Done.',webResearch:run.webResearch});
  await app.refresh();
  setLanguage('en');
  assert.deepEqual(queries(),[first.query,next.query,first.query]);
  assert.ok(panels().every(panel=>!panel.open));
  assert.equal(panels()[2]!.querySelector('.web-source-overview')?.textContent,'Search 3 of 3 | 0 sources | Codex');
  assert.equal(panels()[2]!.querySelector('summary .web-source-query'),null);
  assert.equal(panels()[2]!.querySelector('.web-source-query-box .web-results-label')?.textContent,'Query');
  assert.equal(panels()[2]!.querySelector('.web-provider-summary p')?.textContent,'Latest summary.');
  assert.equal(panels()[2]!.querySelector('a'),null);
  run.errorCode = 'WORKSPACE_READ_REVOKED';
  await app.refresh();
  assert.equal(panels().length,0);
});

test('public citations are spaced in summaries, lists, tables, excerpts and streamed answers without altering Markdown', async t => {
  const api = new FixtureApi();
  const link = '[guida](https://guide.example/intro)';
  const citation = '[[2]](https://docs.example/)';
  const prose = `Città${link}vicine${citation}${link}. (${link}), l’${link}.`;
  const display = 'Città guida vicine [2] guida. (guida), l’guida.';
  const summary = [prose,'','- **Vedi**'+link+'**oggi**.', '',
    '| Name | Value |','|---|---|','| Test | `id`'+link+'1 |','','~~~txt',prose,'~~~'].join('\n');
  const answer = api.state.conversations[0]!.messages[1]!;
  const research: WebResearch = {provider:'Codex',query:'test',observedAt:now,summary,
    sources:[{title:'Guide',url:'https://guide.example/',excerpt:prose}]};
  Object.assign(answer,{status:'streaming',text:'Città',webResearch:research});
  const {root,app} = await setup(t,api);
  const reply = () => root.querySelector<HTMLElement>('[data-message-id=m2]')!;
  const panel = reply().querySelector('.message-web-sources')!;
  assert.equal(panel.querySelector('.web-provider-summary p')?.textContent,display);
  assert.equal(panel.querySelector('.web-provider-summary li')?.textContent,'Vedi guida oggi.');
  assert.equal(panel.querySelector('.web-provider-summary td:last-child')?.textContent,'id guida 1');
  assert.equal(panel.querySelector('.web-source-excerpt')?.textContent,display);
  assert.equal(panel.querySelector('pre code')?.textContent,prose);
  assert.equal(panel.querySelector('pre a'),null);
  assert.equal(panel.querySelector('.web-source-list > li > a')?.textContent,'Guide');
  assert.equal(panel.querySelectorAll('.web-source-list > li').length,1);
  assert.equal(panel.querySelector('.web-provider-summary a')?.textContent,'guida');
  answer.text = prose;
  await app.refresh();
  assert.equal(reply().querySelector('.message-body p')?.textContent,display);
  answer.status = 'complete';
  await app.refresh();
  assert.equal(reply().querySelector('.message-body p')?.textContent,display);
  assert.equal(answer.webResearch!.summary,summary);
  assert.equal(answer.text,prose);
});

test('loading archived activity restores earlier searches without transferring focus between matching tables', async t => {
  const api = new FixtureApi(), run = runFixture('succeeded');
  run.mode = 'chat';
  const table = '| Network | Status |\n|---|---|\n| Main | Online |';
  run.webResearch = {...next,evidenceId:'b',summary:table};
  run.webQuery = next.query;
  Object.assign(api.state.conversations[0]!.messages[1]!,{runId:run.id,status:'complete',webResearch:run.webResearch});
  let reads = 0;
  const original = api.request.bind(api);
  api.request = async function<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (path === '/api/runs/' + run.id) return run as T;
    if (path === '/api/evidence?runId=' + run.id + '&limit=100') {
      reads++;
      return {items:[{id:'a',title:'Ricerca sul web',projectId:run.projectId,runId:run.id,kind:'tool',ok:true,
        output:'',createdAt:first.observedAt,details:{webResearch:{...first,summary:table}}}],total:1,nextCursor:null} as T;
    }
    return original<T>(method,path,body);
  };
  const {root,app,flush} = await setup(t,api);
  const panels = () => [...root.querySelectorAll<HTMLDetailsElement>('.message-web-sources')];
  const tables = () => [...root.querySelectorAll<HTMLElement>('.message-web-sources .message-table-scroll')];
  assert.equal(panels().length,1);
  assert.equal(reads,0);
  panels()[0]!.open = true;
  tables()[0]!.scrollLeft = 52;
  tables()[0]!.focus();
  root.querySelector<HTMLButtonElement>('.load-turn-activity')!.click();
  await flush();
  assert.equal(reads,1);
  assert.deepEqual(panels().map(panel=>panel.open),[false,true]);
  assert.deepEqual(tables().map(table=>table.scrollLeft),[0,52]);
  assert.equal(root.ownerDocument.activeElement,tables()[1]);
  panels()[1]!.querySelector('a')!.focus();
  api.state.conversations[0]!.messages[1]!.text += ' Updated.';
  await app.refresh();
  assert.equal(root.ownerDocument.activeElement,panels()[1]!.querySelector('a'));
});
