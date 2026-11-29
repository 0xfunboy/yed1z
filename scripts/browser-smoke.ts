/** Real Chromium + the application HTTP/SQLite stack; no external inference or deployment. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRoot } from './build-root.ts';
import { Application } from '../src/server.ts';
import { defaultConfig } from '../src/config.ts';
import type { Conversation, Project, Run } from '../src/contracts.ts';
import { now } from '../src/util.ts';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportFile = path.resolve(process.env.YED1Z_BROWSER_REPORT ?? path.join(repository, 'release/evidence/browser-smoke.json'));
const screenshotDirectory = process.env.YED1Z_BROWSER_SCREENSHOTS ? path.resolve(process.env.YED1Z_BROWSER_SCREENSHOTS) : undefined;
const externalRoot = process.env.YED1Z_PLAYWRIGHT_ROOT;
const require = createRequire(import.meta.url);
// Keep browser QA optional: the application and its ordinary tests do not depend on Playwright.
let playwright: any;
if (externalRoot) {
    const root = path.resolve(externalRoot);
    const packageRoot = path.basename(root) === 'node_modules' ? path.join(root, 'playwright') : root;
    playwright = require(packageRoot);
} else playwright = require('playwright');

const checks: Array<{ name: string; ok: boolean; durationMs: number; details?: unknown; error?: string }> = [];
const clientErrors: Array<{ page: string; kind: string; message: string }> = [];
const networkFailures: Array<{ page: string; url: string; status?: number; error?: string }> = [];
const layouts: unknown[] = [];
const startedAt = now();
let modelCalls = 0, application: Application | undefined, browser: any, origin = '', closing = false;
const directory = await mkdtemp(path.join(tmpdir(), 'yed1z-browser-qa-'));
let chromiumVersion = '';
let fatal: string | undefined;
const errorText = (error: unknown): string => error instanceof Error ? error.message : String(error);

async function check(name: string, work: () => Promise<unknown>) {
    const start = Date.now();
    try { const details = await work(); checks.push({ name, ok: true, durationMs: Date.now() - start, details }); }
    catch (error) { checks.push({ name, ok: false, durationMs: Date.now() - start, error: errorText(error) }); }
}
async function settled(page: any) {
    await page.evaluate(async () => { await document.fonts.ready; await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))); });
}
function observe(page: any, label: string) {
    page.on('pageerror', (error: Error) => clientErrors.push({ page: label, kind: 'pageerror', message: error.message }));
    page.on('console', (message: any) => {
        if (message.type() === 'error' && !closing) clientErrors.push({ page: label, kind: 'console', message: message.text() });
    });
    page.on('response', (response: any) => {
        if (response.status() >= 400 && !closing) networkFailures.push({ page: label, url: response.url().replace(origin, ''), status: response.status() });
    });
    page.on('requestfailed', (request: any) => {
        const error = request.failure()?.errorText ?? 'unknown';
        // Navigation, replacement of the event stream, and page closure intentionally abort GETs.
        if (!closing && !(error === 'net::ERR_ABORTED' && request.method() === 'GET')) networkFailures.push({ page: label, url: request.url().replace(origin, ''), error });
    });
}
async function layout(page: any, name: string) {
    await settled(page);
    const result = await page.evaluate(() => {
        const width = window.innerWidth;
        const offenders = Array.from(document.body.querySelectorAll<HTMLElement>('*')).flatMap(element => {
            const box = element.getBoundingClientRect(), style = getComputedStyle(element);
            if (!box.width || !box.height || style.display === 'none' || style.visibility === 'hidden') return [];
            // Inner scroll areas are allowed. The document and essential interactive controls are not.
            return box.right > width + 1 || box.left < -1 ? [{ element: element.tagName.toLowerCase(), id: element.id, className: String(element.className).slice(0, 90), left: Math.round(box.left), right: Math.round(box.right) }] : [];
        }).slice(0, 12);
        const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).map(element => {
            const box = element.getBoundingClientRect();
            return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, height: innerHeight };
        });
        return { width, height: innerHeight, documentWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth,
            theme: document.documentElement.dataset.theme, motion: document.documentElement.dataset.motion, dialogs, offenders };
    });
    layouts.push({ name, ...result });
    if (screenshotDirectory) {
        await mkdir(screenshotDirectory, { recursive: true });
        await page.screenshot({ path: path.join(screenshotDirectory, name + '.png'), fullPage: false });
    }
    assert.ok(result.documentWidth <= result.width + 1 && result.bodyWidth <= result.width + 1, `${name}: document overflow ${JSON.stringify(result)}`);
    for (const box of result.dialogs) assert.ok(box.left >= -1 && box.right <= result.width + 1 && box.top >= -1 && box.bottom <= box.height + 1, `${name}: dialog outside viewport ${JSON.stringify(box)}`);
    return result;
}
async function navigate(page: any, view: string) {
    if (!(await page.locator(`[data-view="${view}"]`).isVisible())) await page.locator('#mobile-menu').click();
    await page.locator(`[data-view="${view}"]`).click();
    await settled(page);
}
async function appearance(page: any, theme: 'light' | 'dark', motion: 'on' | 'off' = 'off') {
    const appearanceButton = page.locator('#appearance-settings');
    const openedNavigation = !await appearanceButton.isVisible();
    if (openedNavigation) await page.locator('#mobile-menu').click();
    await appearanceButton.click();
    await page.locator('#appearance-theme').selectOption(theme);
    await page.locator('#appearance-motion').selectOption(motion);
    await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click();
    await page.waitForFunction((value: string) => document.documentElement.dataset.theme === value, theme);
    if (openedNavigation) await page.keyboard.press('Escape');
}

try {
    await stat(path.join(buildRoot, 'dist/web/app.js'));
    application = new Application({ directory: path.join(directory, 'state'), staticDir: path.join(buildRoot, 'dist/web'), config: {
        ...defaultConfig(), port: 0, telemetryIntervalMs: 300000, targets: [{id:'qa-ssh',nodeId:'strix02',kind:'ssh',sshHost:'unused-fixture',workspaceRoot:'/projects',commands:[]}], defaultEmbeddingProviderId: undefined,
        providers: [{ id: 'browser-fixture-provider', label: 'Fixture · Strix, CUDA e cloud', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:1/v1', enabled: true,
            nodeIds: ['strix01', 'strix02'], resourceGroupIds: [], models: [{ model: 'fixture-only', label: 'Fixture · modello dichiarato, nessuna inferenza reale', contextWindow: 65536, capabilities: ['chat', 'tools'] }] }]
    }, complete: async () => { modelCalls++; throw new Error('Browser smoke must never call inference.'); } });
    const { user, token } = application.store.createUser('Operatore QA', 'operator');
    const colleague = application.store.createUser('Collaboratore QA', 'operator');
    const viewer = application.store.createUser('Lettore QA', 'viewer');
    application.catalog.seed(user);
    const route = application.catalog.models(user)[0];
    const project = application.store.put<Project>('project', { id: 'qa-project', ownerId: user.id, memberIds: [colleague.user.id, viewer.user.id],
        name: 'Eliza · AIR3 · Polar / fixture QA', description: 'Dati fittizi per la verifica del browser; nessun nodo reale.', routes: { primary: route.id }, verifyRecipeIds: [], createdAt: now(), updatedAt: now() });
    const conversation = application.store.put<Conversation>('conversation', { id: 'qa-conversation', ownerId: user.id, projectId: project.id, title: 'RC2 · continuità del progetto e consegna',
        createdAt: now(), updatedAt: now(), messages: [
            { id: 'qa-user-message', role: 'user', text: 'Controlliamo la consegna del modulo condiviso senza confondere le release candidate.', createdAt: now(), status: 'complete' },
            { id: 'qa-assistant-message', role: 'assistant', text: 'Questa è una **fixture di interfaccia**. Nessun test sul cluster è dichiarato.\n\n```text\nartifactDigest: sha256:' + '0123456789abcdef'.repeat(8) + '\n```', createdAt: now(), status: 'complete', source: 'service', actions:[{title:'Azione di esempio per QA',detail:'Output sintetico, nessun comando eseguito.',status:'completed'}] }
        ] });
    application.store.transaction(() => {
        for (let index = 0; index < 205; index++) {
            const timestamp = new Date(Date.now() - (205 - index) * 60000).toISOString();
            application!.store.put<Run>('run', { id: `qa-run-${String(index).padStart(3, '0')}`, ownerId: user.id, projectId: project.id, conversationId: conversation.id,
                goal: `Fixture ${String(index).padStart(3, '0')} · modulo condiviso AIR3 / Polar`, routeId: route.id, mode: 'chat', intent: 'conversation', status: 'succeeded', phase: 'Fixture completata',
                tasks: [], iteration: 0, maxIterations: 1, maxParallel: 1, budget: { callsUsed: 0, outputTokensUsed: 0, maxModelCalls: 1, maxOutputTokens: 128 },
                permissions: { write: false, commands: false, deploy: false }, createdAt: timestamp, updatedAt: timestamp, summary: 'Storico sintetico per QA browser, senza inferenza.' });
        }
    });
    application.store.put('evidence', { id: 'qa-evidence', ownerId: user.id, projectId: project.id, runId: 'qa-run-000', kind: 'test', title: 'Evidenza fittizia per il dossier',
        ok: true, output: 'Fixture di visualizzazione; non attesta collaudi del cluster.', createdAt: now() });
    origin = `http://127.0.0.1:${await application.listen()}`;
    browser = await playwright.chromium.launch({ ...(process.env.YED1Z_BROWSER_EXECUTABLE ? { executablePath: process.env.YED1Z_BROWSER_EXECUTABLE } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    chromiumVersion = browser.version();
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'it-IT', reducedMotion: 'no-preference', colorScheme: 'dark' });
    context.setDefaultTimeout(12000);
    await context.route('**/*', async (requestRoute: any) => {
        const url = requestRoute.request().url();
        if (url.startsWith(origin + '/') || url.startsWith('data:') || url.startsWith('blob:')) await requestRoute.continue();
        else { networkFailures.push({ page: 'context', url, error: 'External browser request blocked' }); await requestRoute.abort(); }
    });
    const page = await context.newPage(); observe(page, 'primary');
    const controlUrl = `${origin}/control#project=${project.id}&conversation=${conversation.id}&view=control`;
    await page.goto(controlUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('#guest-login-btn').click();
    await page.getByPlaceholder('Chiave personale del gateway').fill(token);
    await page.locator('.login-dialog').getByRole('button', { name: 'Accedi', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.login-dialog'));
    await page.locator('#message-input').waitFor({ state: 'visible' });

    await check('login-and-private-project', async () => {
        // Dismissing the login dialog precedes the authenticated bootstrap and thread fetch.
        await page.waitForFunction((projectId: string) =>
            document.querySelector<HTMLSelectElement>('#project-select')?.value === projectId &&
            document.querySelector('#messages')?.textContent?.includes('fixture di interfaccia'), project.id);
        assert.equal(await page.locator('#project-select').inputValue(), project.id);
        assert.ok((await page.locator('#messages').innerText()).includes('fixture di interfaccia'));
        const other = application!.bootstrap(colleague.user);
        assert.equal(other.conversations.some(item => item.id === conversation.id), false);
        return { role: 'operator', otherOperatorCannotReadConversation: true, viewerFixturePresent: !!viewer.user.id };
    });
    await check('deterministic-greeting-zero-model-calls', async () => {
        await page.locator('#mode-select').selectOption('auto');
        await page.locator('#message-input').fill('come stai?');
        const responsePromise = page.waitForResponse((response: any) => response.url().endsWith(`/api/conversations/${conversation.id}/messages`) && response.request().method() === 'POST');
        await page.locator('#send').click();
        const response = await responsePromise, run = await response.json();
        assert.equal(response.status(), 202); assert.equal(run.intent, 'service'); assert.equal(run.status, 'succeeded'); assert.equal(run.budget.callsUsed, 0);
        await page.waitForFunction(() => document.querySelector('#messages')?.textContent?.includes('come stai?'));
        assert.equal(modelCalls, 0);
        return { intent: run.intent, status: run.status, modelCalls };
    });
    await check('stream-preserves-earlier-reading-and-focus',async()=>{
        const stored=application!.store.require<Conversation>('conversation',conversation.id);
        stored.messages.push({id:'qa-streamed-message',role:'assistant',text:'Stream fixture:',createdAt:now(),status:'streaming'});
        application!.store.put('conversation',stored);
        application!.store.emit({ownerId:user.id,projectId:project.id,type:'state.changed'});
        await page.locator('[data-message-id="qa-streamed-message"]').waitFor();
        const old=page.locator('[data-message-id="qa-assistant-message"]');
        const handle=await old.elementHandle();
        await old.locator('details summary').click();
        await old.locator('details summary').focus();
        const selected=await old.evaluate((node:HTMLElement)=>{
            const text=node.querySelector('.message-body p')!.firstChild!;
            const range=document.createRange();range.selectNodeContents(text);const selection=window.getSelection()!;selection.removeAllRanges();selection.addRange(range);return selection.toString();
        });
        let text='Stream fixture:';
        for(let i=0;i<20;i++){
            const delta=' '+i;
            application!.store.emit({ownerId:user.id,projectId:project.id,type:'message.delta',data:{messageId:'qa-streamed-message',delta,offset:text.length}});text+=delta;
        }
        await page.waitForFunction((expected:string)=>document.querySelector('[data-message-id="qa-streamed-message"] .message-body')?.textContent?.includes(expected),text);
        assert.equal(await old.evaluate((node:HTMLElement,previous:HTMLElement)=>node===previous,handle),true);
        assert.equal(await old.locator('details').evaluate((node:HTMLDetailsElement)=>node.open),true);
        assert.equal(await old.locator('summary').evaluate((node:HTMLElement)=>node===document.activeElement),true);
        assert.equal(await page.evaluate(()=>window.getSelection()?.toString()),selected);
        stored.messages.at(-1)!.text=text;stored.messages.at(-1)!.status='complete';application!.store.put('conversation',stored);
        application!.store.emit({ownerId:user.id,projectId:project.id,type:'state.changed'});
        return {deltaEvents:20,earlierTurnKeptMounted:true,expandedActionsPreserved:true,focusPreserved:true,textSelectionPreserved:true};
    });
    for (const width of [1366, 390, 320, 480]) {
        await page.setViewportSize({ width, height: width >= 1000 ? 900 : 844 });
        await navigate(page, 'control');
        for (const theme of ['dark', 'light'] as const) await check(`chat-${width}-${theme}`, async () => {
            await appearance(page, theme);
            const result = await layout(page, `chat-${width}-${theme}`);
            for (const selector of ['#message-input', '#send']) {
                assert.ok(await page.locator(selector).isVisible(), `${selector} hidden`);
                const box = await page.locator(selector).boundingBox();
                assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `${selector} outside viewport`);
            }
            return result;
        });
        await check(`picker-routing-${width}`,async()=>{
            await page.locator('#model-picker').click();
            const dialog=page.locator('.model-choice-dialog');
            await dialog.locator('.routing-editor summary').click();
            const behavior=dialog.getByLabel('Instradamento quando il modello è occupato');
            await behavior.selectOption('pinned');
            assert.ok((await dialog.locator('.model-policy-summary').innerText()).includes('Nessuna rotazione'));
            await behavior.selectOption('auto');
            await dialog.getByLabel('Fra le rotte libere').selectOption('least-cost');
            await dialog.locator('.fallback-choices input').first().check();
            assert.ok((await dialog.locator('.model-policy-summary').innerText()).includes('Costo stimato minore'));
            await layout(page,`picker-routing-${width}`);
            assert.equal(await dialog.getByRole('button',{name:'Collega un account',exact:true}).isVisible(),true);
            await dialog.getByRole('button',{name:'Applica regole al modello attuale',exact:true}).click();
            await dialog.waitFor({state:'detached'});
            return {fixedAccountExplicit:true,authorizedPoolExplicit:true,leastCostSelectable:true,modelCalls};
        });
        await check(`wizard-${width}-keyboard-and-presets`, async () => {
            await page.locator('#quick-connect').focus(); await page.keyboard.press('Enter');
            const dialog = page.locator('.connection-dialog'); await dialog.waitFor({ state: 'visible' });
            for (const preset of ['codex', 'antigravity', 'openai', 'custom']) {
                await dialog.locator(`[data-preset="${preset}"]`).click();
                assert.equal(await dialog.getByLabel('API key', { exact: true }).isVisible(), preset === 'openai' || preset === 'custom');
                assert.equal(await dialog.getByLabel('Indirizzo del servizio', { exact: true }).isVisible(), preset === 'custom');
            }
            const result = await layout(page, `wizard-${width}`);
            await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
            assert.equal(await page.evaluate(() => document.activeElement?.id), 'quick-connect');
            if (width <= 720) {
                await page.locator('#mobile-menu').click();
                assert.equal(await page.locator('#mobile-menu').getAttribute('aria-expanded'), 'true');
                assert.equal(await page.locator('.workspace').evaluate((area: HTMLElement) => area.inert), true);
                await page.locator('#user-action').focus(); await page.keyboard.press('Tab');
                assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.sidebar')), true);
                await page.keyboard.press('Escape');
                assert.equal(await page.locator('#mobile-menu').getAttribute('aria-expanded'), 'false');
                assert.equal(await page.evaluate(() => document.activeElement?.id), 'mobile-menu');
                await page.locator('#show-team').click();
                assert.equal(await page.evaluate(() => document.activeElement?.id), 'close-team');
                await page.keyboard.press('Escape');
                assert.equal(await page.evaluate(() => document.activeElement?.id), 'show-team');
            }
            return result;
        });
        // Always restore a known state after a failed dialog assertion, so other viewports still run.
        await page.keyboard.press('Escape');
        await check(`readiness-${width}`, async () => {
            await navigate(page, 'connections');
            await page.locator('.model-tag').first().click();
            await page.locator('.connection-readiness summary').click();
            assert.ok((await page.locator('.connection-readiness').innerText()).includes('Non ancora verificato'));
            const result = await layout(page, `readiness-${width}`);
            await page.keyboard.press('Escape'); return result;
        });
        await page.keyboard.press('Escape');
        await check(`catalog-agents-workspace-guide-${width}`, async () => {
            await navigate(page, 'models');
            await page.locator('#catalog-search').fill('fixture-only');
            await page.locator('[data-catalog-route]').first().waitFor();
            await layout(page, `catalog-${width}`);
            await navigate(page, 'agents');
            assert.equal(await page.locator('[data-agent-role]').count(), 4);
            await layout(page, `agents-${width}`);
            await navigate(page, 'workspace');
            await page.locator('.workspace-git').waitFor();
            await layout(page, `workspace-${width}`);
            await navigate(page, 'manual');
            await page.locator('.guide-search input').fill('Hydrogen');
            await page.locator('.guide-search input').press('Enter');
            await layout(page, `guide-${width}`);
            return { visibleRoles: 4, searchableCatalog: true, searchableManual: true };
        });
        await check(`ssh-and-project-surfaces-${width}`, async () => {
            for (const view of ['servers','knowledge','releases','journey']) {
                await navigate(page, view);
                assert.ok(await page.locator('#page-title').innerText());
                await layout(page, view + '-' + width);
            }
            await navigate(page,'servers');
            await page.getByRole('button',{name:'Usa nel progetto'}).click();
            const dialog = page.getByRole('dialog');
            assert.equal(await dialog.getByLabel('Macchina di esecuzione').inputValue(),'qa-ssh');
            await page.keyboard.press('Escape');
            return {views:4, targetSelectedBeforeSave:true};
        });
        await check(`infrastructure-${width}`, async () => { await navigate(page, 'infrastructure'); return layout(page, `infrastructure-${width}`); });
    }
    await check('cluster-network-reading-survives-live-telemetry',async () => {
        await navigate(page,'infrastructure');
        const summary = page.locator('.network-details summary').first();
        await summary.click();
        const previous = await summary.elementHandle();
        application!.broadcastTelemetry();
        await page.waitForFunction((old:HTMLElement) => !old.isConnected,previous);
        assert.equal(await summary.evaluate((node:HTMLElement) => node.parentElement?.hasAttribute('open') && node.ownerDocument.activeElement === node),true);
        const table = page.locator('#route-availability .table-wrap').first();
        await table.focus();
        const oldTable = await table.elementHandle();
        application!.broadcastTelemetry();
        await page.waitForFunction((old:HTMLElement) => !old.isConnected,oldTable);
        assert.equal(await table.evaluate((node:HTMLElement) => node.ownerDocument.activeElement === node),true);
        return {expandedNetworkPreserved:true,keyboardFocusOnScrollableTable:true};
    });
    if (process.env.YED1Z_AXE_SCRIPT) {
        // Optional developer audit against synthetic data. Distribute a report without adding an accessibility scanner to the app.
        await page.evaluate(await readFile(process.env.YED1Z_AXE_SCRIPT,'utf8'));
        const audit: Array<{view:string;width:number;theme:string;engine:string;passed:number;manual:string[];
            issues:Array<{rule:string;impact:string|null;help:string;nodes:unknown[]}>}> = [];
        for (const [width,theme] of [[1366,'light'],[390,'dark']] as const) {
            await page.setViewportSize({width,height:900});
            await appearance(page,theme);
            for (const view of ['control','agents','journey','knowledge','releases','models','connections','workspace','servers','infrastructure','manual']) {
                await navigate(page,view);
                const result = await page.evaluate(async () => {
                    const axe = (window as any).axe;
                    const report = await axe.run(document, {runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa'], resultTypes:['violations']});
                    return {engine:axe.version,passed:report.passes.length,manual:report.incomplete.map((v:any)=>v.id),
                        issues:report.violations.map((v:any)=>({rule:v.id,impact:v.impact,help:v.help,nodes:v.nodes.map((n:any)=>({target:n.target,summary:n.failureSummary}))}))};
                });
                audit.push({view,width,theme,...result});
            }
        }
        await mkdir(path.dirname(reportFile),{recursive:true});
        await writeFile(reportFile.replace(/\.json$/,'.accessibility.json'),JSON.stringify(audit,null,2));
        await check('accessibility-automatic-rules',async()=>{
            const violations=audit.flatMap(result=>result.issues.map(issue=>({view:result.view,width:result.width,...issue})));
            assert.equal(violations.length,0,JSON.stringify(violations));
            return {engine:audit[0]?.engine,viewports:2,viewsPerViewport:11,violations:0,
                manualRules:[...new Set(audit.flatMap(result=>result.manual))]};
        });
    }
    await check('reduced-motion-overrides-animation-preference', async () => {
        await appearance(page, 'dark', 'on');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.waitForFunction(() => document.documentElement.dataset.motion === 'off');
        const active = await page.evaluate(() => document.getAnimations().filter(animation => animation.playState === 'running').length);
        assert.equal(active, 0);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await appearance(page, 'dark', 'off');
        return { reducedMotion: true, runningAnimations: active };
    });
    await check('history-pagination-and-delivery-dossier', async () => {
        await page.setViewportSize({ width: 1366, height: 900 });
        await navigate(page, 'journey');
        await page.locator(`[data-project-thread="${conversation.id}"]`).click();
        const activity = page.locator('.project-run-list');
        await activity.locator('[data-project-run]').first().waitFor();
        const oldest = activity.locator('[data-project-run="qa-run-000"]');
        assert.equal(await oldest.count(), 0);
        let pages = 1;
        while (await oldest.count() === 0) {
            const currentCount = await activity.locator('[data-project-run]').count();
            await activity.getByRole('button', { name: 'Carica altre attività', exact: true }).click();
            await page.waitForFunction((previous: number) => document.querySelectorAll('.project-run-list [data-project-run]').length > previous, currentCount);
            pages++;
        }
        const historyRows = await activity.locator('[data-project-run]').count();
        assert.ok(pages > 1 && historyRows > 200);
        await oldest.click();
        await page.locator('.journey-run-heading').filter({ hasText: 'Fixture 000' }).waitFor();
        const downloadPromise = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Dossier consegna', exact: true }).click();
        const download = await downloadPromise;
        const dossier = JSON.parse(await readFile(await download.path(), 'utf8'));
        assert.ok(JSON.stringify(dossier).includes('qa-run-000'));
        assert.ok(JSON.stringify(dossier).includes('qa-evidence'));
        await layout(page, 'journey-1366');
        for (const width of [390, 320, 480]) { await page.setViewportSize({ width, height: 844 }); await layout(page, `journey-${width}`); }
        return { oldestRunReached: true, historyRows, pages, dossierContainsRunAndEvidence: true };
    });
    await check('server-persisted-draft-across-browser-tabs', async () => {
        await navigate(page, 'control');
        const draft = 'Bozza QA da continuare in un’altra interfaccia; non inviare al modello.';
        await page.locator('#message-input').fill(draft);
        await page.waitForResponse((response: any) => response.url().includes(`/drafts/${conversation.id}`) && response.request().method() === 'PUT' && response.status() === 200);
        const second = await context.newPage(); observe(second, 'second-tab');
        await second.goto(controlUrl, { waitUntil: 'domcontentloaded' });
        await second.waitForFunction((text: string) => (document.querySelector('#message-input') as HTMLTextAreaElement | null)?.value === text, draft);
        assert.equal(await second.locator('#message-input').inputValue(), draft);
        await second.close();
        return { sameUser: true, canonicalServerDraft: true, nativeVSCodeHost: false };
    });
    await check('expanded-chat-survives-canonical-append', async () => {
        const chat = application!.store.put<Conversation>('conversation', {
            id: 'qa-expanded-history', ownerId: user.id, projectId: project.id, title: 'RC5 · paging canary', createdAt: now(), updatedAt: now(),
            messages: Array.from({ length: 120 }, (_, index) => ({ id: `qa-history-${index}`, role: 'user', text: `Canonical message ${index}`, createdAt: now(), status: 'complete' })),
        });
        const reader = await context.newPage(); observe(reader, 'history-reader');
        try {
            await reader.goto(`${origin}/control#project=${project.id}&conversation=${chat.id}&view=control`, { waitUntil: 'domcontentloaded' });
            await reader.locator('[data-message-id="qa-history-119"]').waitFor();
            await reader.getByRole('button', { name: 'Carica messaggi precedenti', exact: true }).click();
            const earlier = reader.locator('[data-message-id="qa-history-40"]'); await earlier.waitFor();
            const original = await earlier.elementHandle();
            chat.messages.push({ id: 'qa-history-120', role: 'assistant', text: 'New canonical answer while reading older turns', createdAt: now(), status: 'complete', source: 'service' });
            chat.updatedAt = now(); application!.store.put('conversation', chat);
            application!.store.emit({ ownerId: user.id, projectId: project.id, type: 'state.changed' });
            await reader.locator('[data-message-id="qa-history-120"]').waitFor();
            assert.equal(await earlier.evaluate((element: HTMLElement, previous: HTMLElement) => element === previous, original), true);
            assert.equal(await reader.locator('[data-message-id]').count(), 81);
            return { messages: 121, displayed: 81, earlierTurnKeptMounted: true, transport: 'HTTP + SSE + SQLite' };
        } finally { await reader.close(); }
    });
    await check('upload-stays-with-originating-rc-during-navigation', async () => {
        const nextProject = application!.store.put<Project>('project', { ...project, id: 'qa-project-second-rc', name: 'Second RC · upload canary', createdAt: now(), updatedAt: now() });
        application!.store.put<Conversation>('conversation', { id: 'qa-thread-second-rc', ownerId: user.id, projectId: nextProject.id, title: 'Second RC', createdAt: now(), updatedAt: now(), messages: [] });
        const uploader = await context.newPage(); observe(uploader, 'upload-navigation');
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let received!: (value: { id: string }) => void;
        const accepted = new Promise<{ id: string }>(resolve => { received = resolve; });
        await uploader.route('**/api/artifacts', async (route: any) => {
            const response = await route.fetch(); received(await response.json());
            await gate; await route.fulfill({ response });
        });
        try {
            await uploader.goto(controlUrl, { waitUntil: 'domcontentloaded' });
            await uploader.waitForFunction((id: string) => document.querySelector<HTMLSelectElement>('#project-select')?.value === id, project.id);
            await uploader.locator('#file-input').setInputFiles({ name: 'original-rc.md', mimeType: 'text/markdown', buffer: Buffer.from('Constraints for the original RC only.') });
            let timer: ReturnType<typeof setTimeout> | undefined;
            const artifact = await Promise.race([accepted, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Upload was not accepted')), 12000); })]).finally(() => clearTimeout(timer));
            await uploader.locator('#project-select').selectOption(nextProject.id); release();
            await uploader.waitForFunction(async (args: { path: string; id: string }) => {
                const response = await fetch(args.path); const draft = await response.json();
                return response.ok && draft.attachmentIds?.includes(args.id);
            }, { path: `/api/projects/${project.id}/drafts/${conversation.id}`, id: artifact.id });
            assert.equal(await uploader.locator('#project-select').inputValue(), nextProject.id);
            assert.equal(await uploader.locator('#attachments-preview .attachment-chip').count(), 0);
            return { originalDraftRetainedAttachment: true, nextRcAttachmentCount: 0, transport: 'HTTP + SQLite with delayed upload response' };
        } finally { release(); await uploader.close(); }
    });
    assert.equal(modelCalls, 0);
} catch (error) { fatal = errorText(error); }
finally {
    closing = true;
    if (browser) await browser.close().catch(() => {});
    if (application) await application.close();
    await rm(directory, { recursive: true, force: true });
    const assets: Record<string, string> = {};
    for (const name of ['app.js', 'style.css', 'index.html']) {
        try { assets[name] = createHash('sha256').update(await readFile(path.join(buildRoot, 'dist/web', name))).digest('hex'); }
        catch { assets[name] = 'missing'; }
    }
    const report = { schema: 1, startedAt, finishedAt: now(), runtime: process.version, chromiumVersion,
        environment: 'Real headless Chromium; real Application HTTP API + temporary SQLite; entirely local fictional users and data',
        ok: !fatal && checks.every(item => item.ok) && clientErrors.length === 0 && networkFailures.length === 0 && modelCalls === 0,
        assets, modelCalls, checks, layouts, clientErrors, networkFailures, ...(fatal ? { fatal } : {}),
        limitations: ['320/480px are browser viewport checks, not a native VS Code host session.', 'OAuth completion, external providers, physical GPUs, production deployment and real collaboration accounts were not exercised.', 'Screenshots, when enabled, are local inspection artifacts and are not included in release evidence.', 'Visual smoke checks do not certify accessibility conformance or every user workflow.'] };
    await mkdir(path.dirname(reportFile), { recursive: true });
    await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n');
    process.stdout.write(JSON.stringify({ ok: report.ok, passed: checks.filter(item => item.ok).length, total: checks.length, clientErrors, networkFailures, fatal, report: reportFile }) + '\n');
    if (!report.ok) process.exitCode = 1;
}
