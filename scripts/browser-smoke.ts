/** Real Chromium + the application HTTP/SQLite stack; no external inference or deployment. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRoot } from './build-root.ts';
import { Application } from '../src/server.ts';
import { SessionState } from '../src/session-state.ts';
import { defaultConfig } from '../src/config.ts';
import { acknowledgeDelivery, saveRunWithNotice } from '../src/delivery-notices.ts';
import type { Account, Conversation, ModelRoute, Project, Provider, Run } from '../src/contracts.ts';
import { shortConversationTitle } from '../src/shared/conversation-title.ts';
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
const expectedOfflineFixture: Array<{page:string;url:string;status:number}> = [];
const offlineFixturePath = '/api/projects/qa-ssh-workspace-project/files';
const offlineFixture = (url: string) => {
    const request = new URL(url), pathname = decodeURIComponent(request.pathname);
    return [offlineFixturePath, '/api/workbench/servers/configured:qa-ssh/repositories'].includes(pathname)
        || pathname === '/api/workbench/servers/configured:qa-ssh/tree' &&
           request.searchParams.get('path') === '/projects' && request.searchParams.get('view') === 'explorer'
        || pathname === '/api/workbench/servers/configured:qa-ssh/git' && request.searchParams.get('path') === '/projects';
};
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
async function checkSelectMenu(select: any) {
    await select.click();
    const sizes = await select.evaluate((element: HTMLSelectElement) => {
        const anchor = element.getBoundingClientRect();
        const picker = getComputedStyle(element, '::picker(select)');
        const frame = parseFloat(picker.paddingInlineStart) + parseFloat(picker.borderInlineStartWidth);
        const choices = [...element.options].filter(option => !option.hidden).map(option => {
            const box = option.getBoundingClientRect();
            return { left: box.left, right: box.right, height: box.height };
        });
        return { open: element.matches(':open'), anchor: anchor.width, picker: parseFloat(picker.inlineSize),
            aligned: choices.every(choice => Math.abs(choice.left - anchor.left - frame) <= 1 && choice.right <= anchor.right + 1),
            heights: choices.map(choice => choice.height) };
    });
    assert.ok(sizes.open && sizes.aligned && Math.abs(sizes.anchor - sizes.picker) <= 1, JSON.stringify(sizes));
    return sizes;
}
async function checkWorkspaceContext(page: any, kind: string, name: string, destination?: string, path?: string) {
    const context = page.locator('#workspace-context');
    await context.and(page.locator(`[data-kind="${kind}"]`)).waitFor();
    assert.equal(await context.getAttribute('data-kind'), kind);
    assert.equal((await context.locator('#workspace-context-name').innerText()).trim(), name);
    const result = await context.evaluate((element: HTMLElement) => {
        const bounds = element.getBoundingClientRect();
        const name = element.querySelector<HTMLElement>('#workspace-context-name')!;
        const machine = element.querySelector<HTMLElement>('#workspace-context-machine')!;
        const folder = name.parentElement!;
        const heading = element.parentElement!.querySelector<HTMLElement>('#page-title')!;
        const title = heading.getBoundingClientRect();
        const machineBox = machine.getBoundingClientRect(), folderBox = folder.getBoundingClientRect();
        const hasMachine = !!machine.textContent;
        return {
            sameRow: bounds.right <= title.left + 1 && Math.abs((bounds.top + bounds.bottom) - (title.top + title.bottom)) <= 2,
            fits: bounds.left >= -1 && bounds.right <= innerWidth + 1 && bounds.bottom <= innerHeight + 1,
            nameVisible: name.getBoundingClientRect().width > 0 && element.title.startsWith(name.textContent ?? ''),
            titleVisible: title.width > 0 && heading.title === heading.textContent,
            machineFirst: hasMachine ? machineBox.width > 0 && machineBox.right < folderBox.left : machine.hidden,
            separatesFields: getComputedStyle(folder).borderInlineStartWidth === (hasMachine ? '1px' : '0px'),
            machineAccent: !hasMachine || getComputedStyle(machine).color !== getComputedStyle(name).color,
            neutralFolder: getComputedStyle(name).color === getComputedStyle(heading).color,
            staticLabel: element.tabIndex === -1 && !element.querySelector('summary, button, select, [data-icon="down"]'),
        };
    });
    assert.deepEqual(result, { sameRow: true, fits: true, nameVisible: true, titleVisible: true, machineFirst: true,
        separatesFields: true, machineAccent: true, neutralFolder: true, staticLabel: true });
    await checkSeparatorContrast(context.locator('xpath=following-sibling::*[1]'), 'backgroundColor', 'parent');
    const machine = context.locator('#workspace-context-machine');
    if (await machine.isVisible()) {
        await checkSeparatorContrast(context.locator('.workspace-context-folder'), 'borderInlineStartColor', 'parent');
        await checkSeparatorContrast(machine, 'color', 'parent', 4.5);
    }
    if (destination) {
        const label = await context.locator('#workspace-context-destination').textContent();
        assert.ok(label.includes(destination), `Expected workspace destination ${destination}, got ${label}`);
    }
    if (path) {
        assert.equal(await context.locator('#workspace-context-path').textContent(), path);
        assert.equal((await context.getAttribute('title')).split('\n').at(-1), path);
    }
}
type ContrastColor = 'backgroundColor' | 'borderInlineStartColor' | 'borderInlineEndColor' | 'color';
async function checkSeparatorContrast(separator: any, property: ContrastColor, surface: 'self' | 'parent' = 'self', minimum = 3) {
    const contrasts = await separator.evaluate((element: HTMLElement, args: {property:ContrastColor; surface:'self' | 'parent'}) => {
        const canvas = document.createElement('canvas').getContext('2d')!;
        const luminance = () => {
            const [r, g, b] = Array.from(canvas.getImageData(0, 0, 1, 1).data, value => {
                const channel = value / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        const paint = (color: string) => {
            canvas.fillStyle = color;
            canvas.fillRect(0, 0, 1, 1);
        };
        const root = document.documentElement;
        const theme = root.dataset.theme;
        try {
            return ['light', 'dark'].map(mode => {
                root.dataset.theme = mode;
                const layers: string[] = [];
                for (let layer: HTMLElement | null = args.surface === 'parent' ? element.parentElement : element; layer; layer = layer.parentElement)
                    layers.unshift(getComputedStyle(layer).backgroundColor);
                paint('white');
                for (const layer of layers) paint(layer);
                const background = luminance();
                paint(getComputedStyle(element)[args.property]);
                const line = luminance();
                return (Math.max(line, background) + 0.05) / (Math.min(line, background) + 0.05);
            });
        } finally { root.dataset.theme = theme; }
    }, {property,surface});
    assert.ok(contrasts.every((contrast: number) => contrast >= minimum), `Contrast in light and dark themes: ${contrasts}`);
    return contrasts;
}
async function checkChatSettingsControl(control: any) {
    const icon = control.locator('svg');
    assert.equal(await icon.getAttribute('data-icon'), 'more');
    assert.equal(await icon.isVisible(), true);
    assert.equal((await control.innerText()).trim(), '');
    assert.equal(await control.getAttribute('aria-current'), null);
    assert.equal(await control.getAttribute('aria-pressed'), null);
    const bounds = await control.evaluate((button: HTMLButtonElement) => {
        const box = button.getBoundingClientRect();
        const header = button.closest('.topbar')!.getBoundingClientRect();
        const title = button.closest('.topbar')!.querySelector('.topbar-heading')!.getBoundingClientRect();
        const style = getComputedStyle(button);
        return { width:box.width, height:box.height, plain:button.matches(':hover') ||
                (style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
                    (style.borderTopWidth === '0px' || style.borderTopColor === 'rgba(0, 0, 0, 0)')),
            inside:box.left >= Math.max(header.left, title.right) - 1 && box.right <= header.right + 1 &&
                box.top >= header.top - 1 && box.bottom <= header.bottom + 1 };
    });
    assert.ok(Math.abs(bounds.width - 34) <= 1 && Math.abs(bounds.height - 34) <= 1 &&
        bounds.plain && bounds.inside, JSON.stringify(bounds));
}
async function checkChatSettingsContrast(control: any) {
    const contrasts = await control.evaluate((button: HTMLButtonElement) => {
        const canvas = document.createElement('canvas').getContext('2d')!;
        const luminance = () => {
            const [r, g, b] = Array.from(canvas.getImageData(0, 0, 1, 1).data, value => {
                const channel = value / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        const paint = (color: string) => {
            canvas.fillStyle = color;
            canvas.fillRect(0, 0, 1, 1);
        };
        const root = document.documentElement;
        const currentTheme = root.dataset.theme;
        try {
            return ['light', 'dark'].map(theme => {
                root.dataset.theme = theme;
                const layers: string[] = [];
                for (let layer: HTMLElement | null = button; layer; layer = layer.parentElement)
                    layers.unshift(getComputedStyle(layer).backgroundColor);
                paint('white');
                for (const layer of layers) paint(layer);
                const background = luminance();
                paint(getComputedStyle(button.querySelector('svg path')!).stroke);
                const icon = luminance();
                return (Math.max(icon, background) + 0.05) / (Math.min(icon, background) + 0.05);
            });
        } finally { root.dataset.theme = currentTheme; }
    });
    assert.ok(contrasts.every((contrast: number) => contrast >= 3), `Icon contrast in light and dark themes: ${contrasts}`);
}
// Read the live summary and both pseudo-elements in one browser task. A catalogue
// refresh can replace a Playwright element handle between resolution and evaluation.
function modelGroupMarker(index: number) {
    const summary = document.querySelectorAll<HTMLElement>('.model-choice-dialog[open] details[data-model-section] > summary')[index]!;
    const before = getComputedStyle(summary, '::before'), after = getComputedStyle(summary, '::after');
    const rotation = new DOMMatrixReadOnly(before.transform === 'none' ? undefined : before.transform);
    return {
        drawn: before.content === '""' && before.display !== 'none' && parseFloat(before.width) > 0 &&
            before.borderInlineEndStyle === 'solid' && before.borderBlockEndStyle === 'solid',
        nativeMarkerHidden: getComputedStyle(summary).listStyleType === 'none',
        redundantMarker: !!summary.querySelector('.model-group-chevron, [data-icon="chevron"]') ||
            !['none', 'normal'].includes(after.content),
        angle: Math.round(Math.atan2(rotation.b, rotation.a) * 180 / Math.PI),
    };
}
const recordRow = (primary: any) => primary.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " record-row ")][1]');
async function checkRecordLayout(row: any) {
    const result = await row.evaluate((element: HTMLElement) => {
        const primary = element.querySelector<HTMLElement>('.history-item, .working-folder-choice, #project-select, .control-home-project-name')!;
        const label = primary.querySelector<HTMLElement>('strong, span') ?? primary;
        const info = element.querySelector<HTMLButtonElement>(':scope > .record-info-button')!;
        const p = primary.getBoundingClientRect(), l = label.getBoundingClientRect(), i = info.getBoundingClientRect();
        const bounds = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const labelStyle = getComputedStyle(label);
        return {
            titleOnly: primary.textContent?.trim() === element.textContent?.trim(),
            singleLine: labelStyle.whiteSpace === 'nowrap' && labelStyle.textOverflow === 'ellipsis',
            bordered: style.borderStyle === 'solid' && style.borderWidth === '1px' && style.borderRadius === '0px',
            separate: !primary.contains(info) && i.left >= p.right - 1 && info.getAttribute('aria-haspopup') === 'dialog',
            centered: Math.abs(p.top + p.height / 2 - i.top - i.height / 2) <= 1,
            fits: l.width > 0 && i.width > 0 && l.left >= p.left - 1 && l.right <= p.right + 1 && i.right <= bounds.right + 1,
        };
    });
    assert.deepEqual(result, { titleOnly: true, singleLine: true, bordered: true, separate: true, centered: true, fits: true });
}
async function openRecordDetails(page: any, row: any) {
    await row.locator(':scope > .record-info-button').click();
    const dialog = page.locator('.record-details-dialog[open]');
    await dialog.waitFor();
    return dialog;
}
async function readRecordDetails(dialog: any) {
    return await dialog.locator('dt').evaluateAll((terms: HTMLElement[]) => Object.fromEntries(terms.map(term =>
        [term.textContent, term.nextElementSibling?.textContent?.trim()])));
}
function observe(page: any, label: string) {
    page.on('pageerror', (error: Error) => clientErrors.push({ page: label, kind: 'pageerror', message: error.message }));
    page.on('console', (message: any) => {
        // This fixture deliberately has an unresolvable SSH alias. Its typed
        // unavailable response is recorded separately; other failures still fail QA.
        if(message.type()==='error' && message.text().includes('502') && message.location().url && offlineFixture(message.location().url))return;
        if (message.type() === 'error' && !closing) clientErrors.push({ page: label, kind: 'console', message: message.text() });
    });
    page.on('response', (response: any) => {
        if(response.status()===502 && offlineFixture(response.url())) {
            expectedOfflineFixture.push({page:label,url:response.url().replace(origin,''),status:502});return;
        }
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
async function closedActions(panel:any, expected:number) {
    const actions = panel.locator('details.trace-tool');
    await actions.nth(expected-1).locator('summary.trace-tool-header').waitFor();
    assert.equal(await actions.count(),expected);
    assert.equal(await panel.locator('details.trace-tool[open], .trace-tool-body, .progress-outcome').count(),0);
    const headers = panel.locator('details.trace-tool > summary.trace-tool-header');
    assert.equal(await headers.count(),expected);
    assert.ok(await headers.evaluateAll((elements:HTMLElement[]) => elements.every(header => {
        const bounds = header.getBoundingClientRect();
        return bounds.left >= -1 && bounds.right <= innerWidth+1 && header.scrollWidth <= header.clientWidth+1 &&
            ['.trace-tool-title','.trace-tool-preview','.pill'].every(selector => {
                const part = header.querySelector<HTMLElement>(selector), box = part?.getBoundingClientRect();
                return part?.textContent?.trim() && box && box.width>0 && box.height>0 &&
                    box.left >= bounds.left-1 && box.right <= bounds.right+1;
            });
    })), 'Each closed action must show its title, preview and state within the panel');
    return actions;
}
async function checkDialogButtons(dialog: any, field: string) {
    const sizes = await dialog.evaluate((popup: HTMLElement, selector: string) => {
        const row = popup.querySelector<HTMLElement>('.dialog-actions, .wb-actions')!;
        const fieldBox = popup.querySelector(selector)!.getBoundingClientRect();
        const buttons = [...row.querySelectorAll('button')];
        const [left, right] = buttons.map(button => button.getBoundingClientRect());
        const style = getComputedStyle(row);
        return {
            count: buttons.length, widths: [left.width, right.width], heights: [left.height, right.height],
            gap: right.left - left.right, rowOffset: Math.abs(left.top - right.top),
            edgeOffset: Math.max(Math.abs(fieldBox.left - left.left), Math.abs(fieldBox.right - right.right)),
            divider: style.borderBlockStartWidth, spacing: style.marginBlockStart === style.paddingBlockStart,
            fits: buttons.every(item => item.scrollWidth <= item.clientWidth + 1 && item.scrollHeight <= item.clientHeight + 1)
        };
    }, field);
    assert.ok(sizes.count === 2 && sizes.gap >= 8 && sizes.edgeOffset <= 1 && sizes.rowOffset <= 1 &&
        Math.abs(sizes.widths[0] - sizes.widths[1]) <= 1 && sizes.heights[0] === sizes.heights[1] && sizes.heights[0] >= 38 &&
        sizes.divider === '1px' && sizes.spacing && sizes.fits, JSON.stringify(sizes));
    return sizes;
}
async function checkPanelPair(pair: any, sideBySide: boolean) {
    const panels = await pair.locator(':scope > section').evaluateAll((sections: HTMLElement[]) =>
        sections.map(section => section.getBoundingClientRect().toJSON()));
    assert.equal(panels.length, 2);
    const [first, second] = panels;
    for (const panel of panels) assert.ok(panel.width > 0 && panel.height > 0, 'Both panels are visible');
    if (sideBySide) {
        assert.ok(first.right < second.left && Math.abs(first.top - second.top) <= 1 && Math.abs(first.bottom - second.bottom) <= 1,
            `Side-by-side panels should stretch to the same row: ${JSON.stringify(panels)}`);
    } else {
        assert.ok(first.bottom < second.top && Math.abs(first.left - second.left) <= 1 && Math.abs(first.right - second.right) <= 1,
            `Stacked panels should share their inline edges: ${JSON.stringify(panels)}`);
    }
}
async function openSettings(page: any, section: string) {
    if (await page.locator('#navigation-sidebar[aria-modal=true]').isVisible()) await page.locator('#close-navigation').click();
    if (await page.locator('#agent-drawer[aria-modal=true]').isVisible()) await page.locator('#close-team').click();
    if (!await page.locator('#settings-general').isVisible()) await page.locator('#app-settings').click();
    const group = page.locator(`#settings-${section}`);
    if (await group.getAttribute('open') === null) await group.locator('summary').click();
    return group;
}
async function navigate(page: any, view: string) {
    const section = new Map([
        ['models', 'models'], ['connections', 'models'], ['infrastructure', 'infrastructure'], ['servers', 'infrastructure'], ['manual', 'help'],
    ]).get(view);
    if (section) {
        const group = await openSettings(page, section);
        await group.locator(`[data-view="${view}"]`).click();
    } else if (view === 'control') {
        if (!await page.locator('#control-view').isVisible()) {
            const sidebar = page.locator('#navigation-sidebar');
            const wasOpen = await sidebar.isVisible();
            let activity = page.locator('[data-activity="conversations"]:visible');
            if (!await activity.count()) await page.locator('#wb-toggle-sidebar').click();
            await activity.click();
            if (!wasOpen && await sidebar.isVisible()) await page.locator('#close-navigation').click();
        }
    } else {
        if (await page.locator('#navigation-sidebar[aria-modal=true]').isVisible()) await page.locator('#close-navigation').click();
        if (await page.locator('#agent-drawer[aria-modal=true]').isVisible()) await page.locator('#close-team').click();
        const folder = page.locator('#folder-options-trigger');
        if (!await folder.isVisible()) {
            const project = await page.locator('#project-select').getAttribute('data-project-id');
            await page.locator('#open-home').click();
            await page.locator(`#native-start [data-start-project="${project}"]`).click();
        }
        await folder.click();
        await page.locator(`#folder-options [data-view="${view}"]`).click();
    }
    await settled(page);
}
async function appearance(page: any, theme: 'light' | 'dark', motion: 'on' | 'off' = 'off') {
    const onSettings = await page.locator('#settings-general').isVisible();
    const teamOpen = await page.locator('#close-team').isVisible();
    await openSettings(page, 'general');
    await page.locator('#appearance-settings').click();
    await page.locator('#appearance-theme').selectOption(theme);
    await page.locator('#appearance-motion').selectOption(motion);
    await page.getByRole('dialog').getByRole('button', { name: 'Salva', exact: true }).click();
    await page.waitForFunction((value: string) => document.documentElement.dataset.theme === value, theme);
    if (!onSettings) await page.locator('#view-back').click();
    if (teamOpen && !await page.locator('#close-team').isVisible()) await page.locator('#wb-toggle-team').click();
}
async function switchLanguage(page: any, desired: string | null) {
    if (await page.locator('html').getAttribute('lang') === desired || !desired) return;
    const onSettings = await page.locator('#settings-general').isVisible();
    await openSettings(page, 'general');
    await page.locator('#settings-language').selectOption(desired);
    await page.waitForFunction((language: string) => document.documentElement.lang === language, desired);
    if (!onSettings) await page.locator('#view-back').click();
    await settled(page);
}

try {
    await stat(path.join(buildRoot, 'dist/web/app.js'));
    // Existing installations can update the extension before the coordinator.
    // These scenarios exercise their project-based bootstrap and saved links.
    class PreviousCoordinator extends Application {
        override bootstrap(...args: Parameters<Application['bootstrap']>) {
            const state = super.bootstrap(...args);
            if (state.workbenchFeatures) delete state.workbenchFeatures.serverConversations;
            return state;
        }
    }
    application = new PreviousCoordinator({ directory: path.join(directory, 'state'), staticDir: path.join(buildRoot, 'dist/web'), config: {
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
    const sshProject=application.store.put<Project>('project',{...project,id:'qa-ssh-workspace-project',
        name:'Server SSH · workspace annidato',targetId:'qa-ssh',workspace:'team/Eliza/nested-checkout',createdAt:now(),updatedAt:now()});
    const conversation = application.store.put<Conversation>('conversation', { id: 'qa-conversation', ownerId: user.id, projectId: project.id, title: 'RC2 · continuità del progetto e consegna',
        createdAt: now(), updatedAt: now(), messages: [
            { id: 'qa-user-message', role: 'user', text: 'Controlliamo la consegna del modulo condiviso senza confondere le release candidate.', createdAt: now(), status: 'complete' },
            { id: 'qa-assistant-message', role: 'assistant', text: [
                'Questa è una **fixture di interfaccia**. Nessun test sul cluster è dichiarato.',
                '| Ambiente | Componente | Aggiornamento | Versione | Esito |\n|---|---|---|---:|:---:|\n| Locale | Catalogo | Sincronizzazione completata | 2 | Pronto |',
                '```text\nartifactDigest: sha256:' + '0123456789abcdef'.repeat(8) + '\n```',
            ].join('\n\n'), createdAt: now(), status: 'complete', source: 'service', actions:[{title:'Azione di esempio per QA',detail:'Output sintetico, nessun comando eseguito.',status:'completed'}] }
        ] });
    // Independent navigation fixtures share this chat. Persist its default route
    // up front so opening a second tab does not stage a first-time route edit.
    new SessionState(application.store, application.catalog).saveDraft(user, project.id, conversation.id,
        {text:'', attachmentIds:[], routeId:route.id, expectedRevision:0});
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
    const serverRoot = path.join(directory,'machine');
    await mkdir(path.join(serverRoot,'documents'), {recursive:true});
    await writeFile(path.join(serverRoot,'documents','guide.txt'),'Selected server file');
    await writeFile(path.join(serverRoot,'logo.png'),await readFile(path.join(buildRoot,'dist/web/logo.png')));
    await mkdir(path.join(serverRoot,'.ssh'));
    await mkdir(path.join(serverRoot,'build'));
    await writeFile(path.join(serverRoot,'build','compiled.js'),'// Read-only build preview');
    const currentServer = new Application({directory:path.join(directory,'server-state'),staticDir:path.join(buildRoot,'dist/web'),
        config:{...defaultConfig(), port:0, nodes:[], providers:[], targets:[{kind:'local',id:'studio',nodeId:'studio',
            workspaceRoot:serverRoot,commands:[]}]},complete:async()=>{ modelCalls++; throw new Error('Unexpected model request'); }});
    try {
        const address = 'http://127.0.0.1:'+await currentServer.listen();
        const owner = currentServer.store.createUser('Server QA','admin');
        for (const width of [1366,360]) await check('server-conversations-'+width,async()=>{
            const ctx=await browser.newContext({viewport:{width,height:860},locale:'it-IT'});
            try {
                assert.ok((await ctx.request.post(address+'/api/login',{data:{key:owner.token}})).ok());
                const ui=await ctx.newPage(); observe(ui,'server-conversations-'+width);
                await ui.goto(address+'/control');
                const server=ui.locator('#native-start [data-start-server="configured:studio"]');
                const profile = ui.locator('#wb-profile-menu');
                await profile.locator('summary').press('ArrowDown');
                assert.deepEqual(await profile.getByRole('menuitem').allTextContents(), ['Esci']);
                assert.ok(await profile.locator('#user-action').evaluate((button: HTMLElement) => button === document.activeElement));
                await layout(ui, `server-profile-${width}`);
                await ui.keyboard.press('Escape');
                let releaseTree!:()=>void;
                const gate = new Promise<void>(resolve=>{ releaseTree=resolve; });
                await ui.route('**/api/workbench/servers/*/tree?*',async (route:any)=>{
                    await gate;
                    await route.continue();
                },{times:1});
                const loader = ui.locator('#workbench-loading');
                try {
                    await server.click();
                    await loader.waitFor({state:'visible', timeout:3000});
                    const covered = await loader.evaluate((node:HTMLElement)=>{
                        const box=node.getBoundingClientRect(), style=getComputedStyle(node);
                        const surface=document.querySelector<HTMLElement>('.control-room-interface')!;
                        const rows = style.gridTemplateRows.split(' ').map(value=>parseFloat(value));
                        return box.top===0 && box.left===0 && box.width===innerWidth && box.height===innerHeight &&
                            rows.length===3 && rows[1]>0 && Math.abs(rows[0]-rows[2])<1 &&
                            style.justifyItems==='center' && !style.backgroundColor.startsWith('rgba') &&
                            surface.inert && getComputedStyle(surface).visibility==='hidden' && node.scrollWidth<=node.clientWidth;
                    });
                    assert.ok(covered, 'Server switch must hide the UI and centre the spinner in the viewport');
                    await layout(ui,`server-loading-${width}`);
                } finally { releaseTree(); }
                await loader.waitFor({state:'hidden',timeout:8500});
                assert.equal(await ui.getByRole('button',{name:'Nuovo progetto',exact:true}).count(),0);
                const activity = async (id:string)=>{
                    if (width <= 720 && !await ui.locator('#navigation-sidebar').isVisible()) await ui.locator('#wb-toggle-sidebar').click();
                    await ui.locator((width > 720 ? '#wb-activitybar' : '#wb-mobile-activities')+' [data-activity="'+id+'"]').click();
                };
                const before = currentServer.store.all('conversation').length;
                await activity('git');
                if (width<=720 && await ui.locator('#navigation-sidebar').isVisible()) await ui.keyboard.press('Escape');
                const gitHome = ui.locator('#page-view .workspace-git[data-git-home]');
                await gitHome.locator('.git-overview .workspace-execution').waitFor();
                await gitHome.locator('.git-overview .git-repository').waitFor();
                assert.ok((await gitHome.innerText()).includes(serverRoot));
                await layout(ui,`git-before-chat-${width}`);
                await activity('explorer');
                const explorerToolbar = ui.locator('.wb-explorer-toolbar');
                const groups = await explorerToolbar.evaluate((toolbar: HTMLElement) => {
                    const path = toolbar.querySelector<HTMLElement>('.wb-explorer-path')!;
                    const actions = toolbar.querySelector<HTMLElement>('.wb-explorer-actions')!;
                    const boxed = (element: HTMLElement) => {
                        const style = getComputedStyle(element);
                        return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
                            .every(width => width === '1px');
                    };
                    const row = toolbar.getBoundingClientRect(), left = path.getBoundingClientRect(), right = actions.getBoundingClientRect();
                    return {boxed:boxed(path) && boxed(actions), alignedRight:Math.abs(right.right-row.right)<=1,
                        separated:left.right<=right.left-1 || left.bottom<=right.top-1, actions:actions.querySelectorAll('button').length,
                        fullPath:path.title};
                });
                assert.deepEqual(groups,{boxed:true,alignedRight:true,separated:true,actions:5,fullPath:serverRoot});
                assert.equal(await ui.locator('.sidebar-project-context').evaluate((node:HTMLElement)=>getComputedStyle(node).borderBlockEndWidth),'0px');
                const tree = ui.locator('#wb-context-panel [role="tree"]');
                const protectedRow = tree.getByRole('treeitem',{name:'.ssh · cartella · sola lettura',exact:true});
                await protectedRow.waitFor();
                assert.equal(await protectedRow.getAttribute('aria-expanded'),'false');
                assert.equal(await protectedRow.locator('[data-icon="lock"]').count(),0);
                assert.equal(await tree.locator('.wb-help').count(),0);
                const menu = ui.locator('.wb-context-menu');
                const rowBox = await protectedRow.boundingBox();
                assert.ok(rowBox);
                await ui.mouse.click(rowBox.x+rowBox.width/2,rowBox.y+rowBox.height/2,{button:'right'});
                await menu.waitFor();
                assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['Copia percorso','Copia percorso dalla root']);
                await ui.keyboard.press('Escape');
                await menu.waitFor({state:'detached'});
                const emptySpace = await tree.evaluate((element: HTMLElement) => {
                    const box = element.getBoundingClientRect();
                    const last = element.lastElementChild!.getBoundingClientRect();
                    const container = element.closest('.sidebar-content')!.getBoundingClientRect();
                    return {x:Math.floor(box.width/2),y:Math.floor(box.height-20),free:box.bottom-last.bottom,
                        reachesBottom:Math.abs(box.bottom-container.bottom)<=1};
                });
                assert.ok(emptySpace.free>=64 && emptySpace.reachesBottom, JSON.stringify(emptySpace));
                await tree.click({button:'right',position:{x:emptySpace.x,y:emptySpace.y}});
                await menu.getByRole('menuitem',{name:'Nuovo file…',exact:true}).waitFor();
                const menuBounds = await menu.boundingBox();
                assert.ok(menuBounds && menuBounds.width<=240 && menuBounds.height<=220, JSON.stringify(menuBounds));
                assert.equal(await menu.locator('[role="menuitem"] svg').count(),5);
                assert.equal(await menu.getByRole('separator').count(),2);
                await ui.keyboard.press('End');
                assert.equal(await menu.locator(':focus').innerText(),'Apri terminale qui');
                await ui.keyboard.press('ArrowDown');
                assert.equal(await menu.locator(':focus').innerText(),'Nuovo file…');
                assert.ok(menuBounds && menuBounds.x>=3 && menuBounds.x+menuBounds.width<=width-3
                    && menuBounds.y>=3 && menuBounds.y+menuBounds.height<=860-3, JSON.stringify(menuBounds));
                await layout(ui,`explorer-background-menu-${width}`);
                await menu.getByRole('menuitem',{name:'Nuova cartella…',exact:true}).click();
                const createFolder = ui.getByRole('dialog',{name:'Nuova cartella',exact:true});
                await createFolder.getByText(`studio · ${serverRoot}`,{exact:true}).waitFor();
                await checkDialogButtons(createFolder,'.wb-folder-create input');
                await layout(ui,`explorer-create-folder-${width}`);
                await ui.keyboard.press('Escape');
                await createFolder.waitFor({state:'detached'});
                await tree.press('Shift+F10');
                await menu.getByRole('menuitem',{name:'Copia percorso',exact:true}).waitFor();
                await ui.keyboard.press('Escape');
                await menu.waitFor({state:'detached'});
                await layout(ui,`explorer-toolbar-${width}`);
                if (width>720) {
                    const folder=ui.locator('.wb-tree-row').filter({hasText:'documents'});
                    await folder.click();
                    await ui.locator('.wb-tree-row').filter({hasText:'guide.txt'}).click();
                    await ui.getByRole('dialog').getByText('Selected server file').waitFor();
                    await ui.keyboard.press('Escape');
                    await ui.locator('.wb-folder-breadcrumbs button').first().click();
                }
                await ui.locator('#page-view .wb-folder-view').waitFor();
                assert.equal(await ui.locator('#native-start').isVisible(),false);
                if (width<=720 && await ui.locator('#navigation-sidebar').isVisible()) await ui.keyboard.press('Escape');
                await ui.locator('.wb-folder-tile').filter({hasText:'build'}).click();
                await ui.locator('.wb-folder-tile').filter({hasText:'compiled.js'}).click();
                await ui.getByRole('dialog').getByText('// Read-only build preview').waitFor();
                await ui.keyboard.press('Escape');
                await ui.locator('.wb-folder-breadcrumbs button').first().click();
                await ui.locator('.wb-folder-tile').filter({hasText:'logo.png'}).click();
                const image = ui.locator('.wb-image-preview img');
                await image.waitFor();
                await image.evaluate((img:HTMLImageElement)=>img.decode());
                assert.ok(await image.evaluate((img:HTMLImageElement)=>img.naturalWidth>0 && img.naturalHeight>0 && img.getBoundingClientRect().right<=innerWidth+1));
                await ui.locator('[data-image-zoom="actual"]').click();
                await ui.locator('[data-image-zoom="fit"]').click();
                await layout(ui,`image-before-chat-${width}`);
                await ui.keyboard.press('Escape');
                await image.waitFor({state:'hidden'});
                assert.equal(currentServer.store.all('conversation').length,before);
                await activity('conversations');
                if (width <= 720) await ui.keyboard.press('Escape');
                const creation=ui.waitForResponse((response:any)=>response.url().endsWith('/conversations') && response.request().method()==='POST');
                await ui.locator('#home-new-conversation').click();
                const receipt=await creation;
                assert.equal(receipt.status(),201);
                const payload=await receipt.json();
                assert.equal(payload.project.serverId,'configured:studio');
                await ui.locator('#message-input').waitFor({state:'visible'});
                const link=new URLSearchParams({view:'control',server:'configured:studio',conversation:payload.conversation.id});
                await ui.goto(address+'/control#'+link);
                await ui.locator('#message-input').waitFor({state:'visible'});
                const badge=ui.locator('#workspace-context[data-chat-workspace]');
                await badge.waitFor();
                assert.equal(await badge.locator('#workspace-context-machine').innerText(),'studio');
                assert.equal(await badge.locator('#workspace-context-name').innerText(),serverRoot);
                const badgeLayout = await badge.evaluate((element: HTMLElement) => {
                    const box = element.getBoundingClientRect();
                    const heading = document.querySelector('#page-title')!.getBoundingClientRect();
                    const folderButton = document.querySelector('#chat-folder-scope')!.getBoundingClientRect();
                    const divider = element.nextElementSibling!.getBoundingClientRect();
                    const path = element.querySelector<HTMLElement>('#workspace-context-name')!;
                    const machine = element.querySelector<HTMLElement>('#workspace-context-machine')!;
                    const machineStyle = getComputedStyle(machine);
                    const pathStyle = getComputedStyle(path);
                    const folder = path.parentElement!;
                    return {
                        machineFont: parseFloat(machineStyle.fontSize),
                        pathFont: parseFloat(pathStyle.fontSize),
                        sameFontSize: Math.abs(parseFloat(machineStyle.fontSize) - parseFloat(pathStyle.fontSize)) <= 0.5,
                        fullWidth: path.clientWidth >= path.scrollWidth,
                        nameVisible: heading.width > 0 && heading.height > 0,
                        onscreen: box.left >= 0 && box.right <= innerWidth + 1,
                        machineAccent: machineStyle.color !== pathStyle.color,
                        grouped: getComputedStyle(element).borderInlineStartWidth === '1px'
                            && getComputedStyle(folder).borderInlineStartWidth === '1px',
                        ordered: box.right < divider.left + 1 && divider.right <= heading.left + 1
                            && Math.abs((box.top + box.bottom) - (heading.top + heading.bottom)) <= 2,
                        folderActionPositioned: innerWidth > 720 ? folderButton.left >= heading.right - 1 : folderButton.bottom <= box.top + 1,
                    };
                });
                assert.ok(badgeLayout.machineFont >= 11 && badgeLayout.machineFont <= 14 && badgeLayout.sameFontSize
                    && badgeLayout.fullWidth && badgeLayout.nameVisible && badgeLayout.onscreen
                    && badgeLayout.machineAccent && badgeLayout.grouped && badgeLayout.ordered && badgeLayout.folderActionPositioned,
                    JSON.stringify(badgeLayout));
                await checkSeparatorContrast(badge.locator('xpath=following-sibling::*[1]'), 'backgroundColor', 'parent');
                await checkSeparatorContrast(badge.locator('.workspace-context-folder'), 'borderInlineStartColor', 'parent');
                await checkSeparatorContrast(badge.locator('#workspace-context-machine'), 'color', 'parent', 4.5);
                if (screenshotDirectory) {
                    await mkdir(screenshotDirectory,{recursive:true});
                    await ui.screenshot({path:path.join(screenshotDirectory,'server-chat-workspace-'+width+'.png')});
                }
                await ui.locator('#chat-options').click();
                const options = ui.locator('.conversation-options-dialog[open]');
                const shortcuts = options.locator('section').filter({has:ui.getByRole('heading',{name:'Strumenti della cartella',exact:true})});
                const tools = (buttons: any) => buttons.evaluateAll((items: HTMLButtonElement[]) => items.map(button =>
                    [button.innerText.trim(),button.querySelector('svg')?.getAttribute('data-icon')]));
                const shared = await tools(shortcuts.locator('button'));
                assert.deepEqual(shared,[['Cartella e Git','git'],['Agenti','people'],['Conoscenza','book'],
                    ['Percorso di lavoro','activity'],['Consegne e rilasci','rocket']]);
                assert.equal(await options.locator('.conversation-tool-location code').innerText(),serverRoot);
                const groupLayout = await options.evaluate((dialog: HTMLElement) => {
                    const body = dialog.querySelector<HTMLElement>('.dialog-body')!;
                    const sections = [...body.querySelectorAll<HTMLElement>('.conversation-settings-groups > * + *')];
                    return {aligned: body.scrollWidth<=body.clientWidth+1, divided: sections.length>1 && sections.every(item=>{
                        const style=getComputedStyle(item);
                        return style.borderBlockStartWidth==='1px' && style.marginBlockStart===style.paddingBlockStart;
                    })};
                });
                assert.deepEqual(groupLayout,{aligned:true,divided:true});
                await layout(ui,`server-chat-settings-${width}`);
                const positionSaved = ui.waitForResponse((response: any) => response.url().endsWith('/api/me/position')
                    && response.request().method() === 'PATCH' && response.request().postDataJSON().view === 'knowledge');
                await shortcuts.getByRole('button',{name:'Conoscenza',exact:true}).click();
                const saved = await positionSaved;
                assert.ok(saved.ok()); await saved.finished();
                await ui.locator('#project-knowledge-content').waitFor();
                const checkTool = async (view:string) => {
                    const location = new URLSearchParams(new URL(ui.url()).hash.slice(1));
                    assert.equal(location.get('view'),view);
                    assert.equal(location.get('server'),payload.project.serverId);
                    assert.equal(location.get('conversation'),payload.conversation.id);
                    assert.equal(await ui.locator('#folder-options-trigger, #chat-folder-scope, #chat-options').filter({visible:true}).count(),0);
                    assert.equal(await badge.locator('#workspace-context-name').innerText(),serverRoot);
                };
                await checkTool('knowledge');
                await ui.reload();
                await ui.locator('#project-knowledge-content').waitFor();
                await checkTool('knowledge');
                await layout(ui,`server-knowledge-${width}`);
                await ui.locator('#view-back').click();
                assert.equal(await options.count(), 0, 'Reloading a tool restores the chat without a transient menu');
                await ui.locator('#chat-options').press('Enter');
                for (const [view, selector] of [['knowledge','#project-knowledge-content'],['journey','.project-thread-head'],['agents','.project-missions'],
                        ['releases','.project-release-list'],['workspace','.workspace-git']] as const) {
                    await options.locator(`[data-chat-tool="${view}"]`).click();
                    await ui.locator(selector).waitFor();
                    await checkTool(view);
                    if(view==='journey') assert.equal(await ui.locator('.project-journey-index').count(),0);
                    if(view!=='knowledge') await layout(ui,`server-${view}-tool-${width}`);
                    await ui.locator('#view-back').click();
                    await options.locator(`[data-chat-tool="${view}"]:focus`).waitFor();
                    assert.equal(await options.getAttribute('data-managed-conversation'),payload.conversation.id);
                    assert.equal(await options.locator('.conversation-tool-location code').innerText(),serverRoot);
                }
                await ui.keyboard.press('Escape');
                await ui.locator('#chat-options:focus').waitFor();
                await ui.locator('#message-input').waitFor({state:'visible'});
                assert.equal(new URLSearchParams(new URL(ui.url()).hash.slice(1)).get('conversation'),payload.conversation.id);
                if (width > 720) {
                    const draft=ui.locator('#message-input');
                    await draft.fill('Bozza del server');
                    await ui.locator('#wb-activitybar [data-activity="explorer"]').click();
                    await ui.locator('#page-view .wb-folder-view').waitFor();
                    assert.equal(await ui.locator('#control-view').isVisible(),false);
                    const search=ui.locator('.wb-explorer-list input[type="search"]');
                    await search.fill('guide');
                    const file=ui.locator('.wb-tree-row').filter({hasText:'guide.txt'});
                    await file.click();
                    await ui.locator('#wb-file-editor').getByText('Selected server file').waitFor();
                    await ui.locator('#wb-document-tabs').getByRole('tab',{name:'Chat',exact:true}).click();
                    await ui.locator('#control-view').waitFor();
                    assert.equal(await draft.inputValue(),'Bozza del server');
                }
                await ui.locator('#view-back').click();
                await ui.locator('#home-history').waitFor({state:'visible'});
                assert.equal(await ui.locator('#native-start [data-start-server]').count(),0);
                let deliveryToastVerified = false;
                if (width > 720) {
                    const makeDelivery = (id: string, digest: string) => saveRunWithNotice(currentServer.store, {
                        id, ownerId: owner.user.id, projectId: payload.project.id, conversationId: payload.conversation.id,
                        goal: 'Crea created.txt', routeId: 'browser-test', mode: 'mission', intent: 'work', status: 'succeeded',
                        phase: 'Consegnato', tasks: [], iteration: 0, maxIterations: 1, maxParallel: 1,
                        budget: { callsUsed: 0, outputTokensUsed: 0, maxModelCalls: 1, maxOutputTokens: 128 },
                        permissions: { write: true, commands: false, deploy: false }, createdAt: now(), updatedAt: now(),
                        verificationPassed: true,
                        verification: { digest, workspaceDigest: 'e'.repeat(64), definitionDigest: 'f'.repeat(64),
                            verifiedAt: now(), evidenceIds: [], outputFiles: [{ path: 'created.txt', artifactId: 'a1', sha256: '1'.repeat(64) }] },
                    });
                    makeDelivery('qa-delivery-click', 'd'.repeat(64));
                    await ui.goto(address + '/control');
                    const toast = ui.locator('[data-delivery-notice="qa-delivery-click"]');
                    await toast.waitFor({state:'visible'});
                    const pointer = await toast.evaluate((element: HTMLElement) => ({
                        stack: getComputedStyle(element.parentElement!).pointerEvents,
                        toast: getComputedStyle(element).pointerEvents,
                    }));
                    assert.deepEqual(pointer, { stack: 'none', toast: 'auto' });
                    await toast.getByRole('button', { name: 'Chiudi', exact: true }).click();
                    await toast.waitFor({state:'detached'});

                    makeDelivery('qa-delivery-nav', 'c'.repeat(64));
                    await ui.goto(address + '/control');
                    await ui.locator('[data-delivery-notice="qa-delivery-nav"]').waitFor({state:'visible'});
                    await ui.locator('#native-start [data-start-server="configured:studio"]').click();
                    await ui.locator('#home-new-conversation').click();
                    await ui.locator('#message-input').waitFor({state:'visible'});
                    assert.equal(await ui.locator('[data-delivery-notice]').count(), 0);
                    acknowledgeDelivery(currentServer.store, owner.user, 'qa-delivery-nav', 'c'.repeat(64));
                    deliveryToastVerified = true;
                }
                return {width,server:payload.project.serverId,directConversation:true,treeBeforeChat:width>720,deliveryToastVerified,
                    coveredSpinner:true,gitBeforeChat:true,imagePreviewBeforeChat:true,
                    explorerFullHeightMenu:true,folderScopeVerified:true,protectedNamesVisible:true,protectedMenuCopyOnly:true,
                    conversationTools:shared, settingsBackRestoresFocus:true, hiddenOutsideChat:true, restoredAfterReload:true, categoryDividers:groupLayout.divided};
            } finally { await ctx.close(); }
        });
        await check('archive-machine-and-latest-title',async () => {
            const ctx=await browser.newContext({viewport:{width:1366,height:840},locale:'it-IT'});
            try {
                assert.ok((await ctx.request.post(address+'/api/login',{data:{key:owner.token}})).ok());
                const source = currentServer.store.all<Project>('project').find(item=>item.serverId==='configured:studio')!;
                assert.ok(source.serverDirectory?.machineIdentity);
                const old = currentServer.store.put<Project>('project',{...source,id:'old-home',serverId:'retired',
                    name:'Server-Laboratorio',serverConversationHome:true});
                const saved = currentServer.store.put<Conversation>('conversation',{id:'older-thread',projectId:old.id,
                    ownerId:owner.user.id,title:'Versione precedente',createdAt:now(),updatedAt:now(),messages:[]});
                // A matching path on a different machine must never expose the studio archive.
                currentServer.config.targets.push({kind:'local',id:'other',nodeId:'other',resourceMachineId:'qa-other',
                    workspaceRoot:serverRoot,commands:[]});
                const other = currentServer.store.put<Project>('project',{...source,id:'other-home',serverId:'configured:other',
                    name:'Altro server',targetId:'other',serverDirectory:undefined});
                currentServer.store.put<Conversation>('conversation',{...saved,id:'other-thread',projectId:other.id,title:'Altra macchina'});
                const ui=await ctx.newPage(); observe(ui,'archive');
                await ui.goto(address+'/control');
                const otherServer = ui.locator('#native-start [data-start-server="configured:other"]');
                await otherServer.waitFor();
                assert.equal(await ui.locator('#native-start [data-start-server=archive]').count(),0);
                await otherServer.click();
                await ui.locator('#home-history [data-conversation-id=other-thread]').waitFor();
                const row = ui.locator('#home-history [data-conversation-id=older-thread]');
                const archive = ui.locator('#home-history-archive');
                assert.ok(await archive.isHidden());
                assert.equal(await row.count(),0);
                await ui.locator('#wb-toggle-sidebar').click();
                assert.ok(await ui.locator('#history-archive').isHidden());
                await ui.locator('#project-select').click();
                const picker = ui.locator('#working-folder-picker');
                await picker.waitFor();
                assert.equal(await picker.locator('[data-start-server=archive]').count(),0);
                await picker.locator('[data-start-server="configured:studio"]').click();
                await ui.locator('#home-history [data-conversation-id]').first().waitFor();
                assert.equal(await row.count(),0);
                await archive.click();
                await row.getByText(saved.title,{exact:true}).waitFor();
                assert.equal(await ui.locator('#home-history [data-conversation-id]').count(),1);
                if (await ui.locator('#wb-toggle-sidebar').getAttribute('aria-expanded') === 'true')
                    await ui.locator('#wb-toggle-sidebar').click();
                const title = 'Ripristino ambiente di sviluppo';
                const renamed = await ctx.request.patch(address+'/api/conversations/'+saved.id, {
                    headers:{Origin:address},data:{title,expectedTitle:saved.title}});
                assert.equal(renamed.status(),200);
                await row.getByText(title,{exact:true}).waitFor();
                assert.equal(await row.locator('.history-machine').innerText(),old.name);
                for (const width of [1366,320]) {
                    await ui.setViewportSize({width,height:840});
                    await layout(ui,'archived-chat-'+width);
                }
                await row.click();
                await ui.locator('#page-title').filter({hasText:title}).waitFor();
                assert.equal(await ui.locator('#workspace-context-machine').innerText(),old.name);
                return {renamed:true,serverPreserved:true,machineScoped:true,globalArchiveRemoved:true};
            } finally { await ctx.close(); }
        });
    } finally { await currentServer.close(); }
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
    const login = page.locator('.login-dialog');
    const keyField = page.getByPlaceholder('Chiave personale del gateway');
    await keyField.waitFor({ state: 'visible' });
    await check('control-room-opens-directly-on-key-login', async () => {
        const viewport = page.viewportSize()!;
        try {
            for (const width of [320, 1366]) {
                await page.setViewportSize({ width, height: 900 });
                assert.equal(await login.isVisible(), true, `login opens at ${width}px`);
                assert.equal(await page.locator('.control-room-interface').isVisible(), false, `workbench hidden at ${width}px`);
                assert.equal(await page.locator('.node-card').count(), 0);
                assert.equal(await keyField.evaluate((field: HTMLElement) => field === document.activeElement), true, `key field focused at ${width}px`);
                await page.keyboard.press('Escape');
                assert.equal(await login.isVisible(), true, `Escape keeps login open at ${width}px`);
                await layout(page, `control-login-${width}`);
            }
        } finally { await page.setViewportSize(viewport); }
        return { widths: [320, 1366], keyFocused: true, dashboardVisible: false, escapeLeavesLoginOpen: true };
    });
    await keyField.fill(token);
    await page.locator('.login-dialog').getByRole('button', { name: 'Accedi', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.login-dialog'));
    await page.locator('#message-input').waitFor({ state: 'visible' });

    await check('login-and-private-project', async () => {
        // Dismissing the login dialog precedes the authenticated bootstrap and thread fetch.
        await page.waitForFunction((projectId: string) =>
            document.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId === projectId &&
            document.querySelector('#messages')?.textContent?.includes('fixture di interfaccia'), project.id);
        assert.equal(await page.locator('#project-select').getAttribute('data-project-id'), project.id);
        assert.ok((await page.locator('#messages').innerText()).includes('fixture di interfaccia'));
        const other = application!.bootstrap(colleague.user);
        assert.equal(other.conversations.some(item => item.id === conversation.id), false);
        return { role: 'operator', otherOperatorCannotReadConversation: true, viewerFixturePresent: !!viewer.user.id };
    });
    await check('profile-identifies-key-owner-and-switches-without-retaining-private-chats', async () => {
        const accountContext = await browser.newContext({ viewport: { width: 320, height: 900 }, locale: 'it-IT' });
        const ui = await accountContext.newPage();
        observe(ui, 'home-identity');
        const signIn = async (key: string, name: string) => {
            await ui.getByPlaceholder('Chiave personale del gateway').fill(key);
            await ui.locator('.login-dialog').getByRole('button', { name: 'Accedi', exact: true }).click();
            await ui.locator('#wb-profile-menu').getByText(name, { exact: true }).first().waitFor();
            assert.equal(await ui.locator('.wb-profile-name').textContent(), name);
        };
        try {
            await ui.goto(origin + '/control');
            await signIn(token, user.name);
            await layout(ui, 'home-project-identity-320');
            await ui.locator(`#native-start [data-start-project="${project.id}"]`).click();
            await ui.locator('#home-history').getByText(shortConversationTitle(conversation.title), { exact: true }).waitFor();
            assert.equal(await ui.locator('.wb-profile-name').textContent(), user.name);
            assert.equal(await ui.locator('#native-start .control-home-identity, #home-settings').count(), 0);
            await ui.locator('#wb-profile-menu summary').click();
            await ui.locator('#user-action').click();
            await ui.locator('.login-dialog').waitFor();
            assert.equal(await ui.locator('.control-room-interface').isVisible(), false);
            assert.equal(await ui.locator('#native-start').getByText(shortConversationTitle(conversation.title), { exact: true }).count(), 0);
            await signIn(colleague.token, colleague.user.name);
            const restore = await accountContext.request.post(origin + '/api/auth/verify', {
                headers: { Authorization: `Bearer ${token}` }, data: { admin_key: token },
            });
            assert.equal(restore.status(), 200);
            assert.equal(restore.headers()['set-cookie'], undefined);
            await ui.reload();
            await ui.locator('#wb-profile-menu').getByText(colleague.user.name, { exact: true }).first().waitFor();
            await ui.locator(`#native-start [data-start-project="${project.id}"]`).click();
            await ui.locator('#home-history').getByText('Qui troverai le tue chat di questo progetto.').waitFor();
            assert.equal(await ui.locator('#home-history').getByText(shortConversationTitle(conversation.title), { exact: true }).count(), 0);
            assert.equal(await ui.locator('.wb-profile-name').textContent(), colleague.user.name);
            return { identityOnBothSteps: true, explicitAccountSwitch: true, oldDashboardClientCannotReplaceSession: true, privateChatHidden: true };
        } finally { await accountContext.close(); }
    });
    await check('profile-keeps-history-in-the-sidebar-and-preserves-the-draft', async () => {
        const ui = await context.newPage();
        observe(ui, 'profile-menu');
        const menu = ui.locator('#wb-profile-menu'), trigger = menu.locator('summary');
        const views = menu.getByRole('menuitem', { name: 'Viste personali' });
        try {
            await ui.goto(controlUrl, { waitUntil: 'domcontentloaded' });
            await ui.locator('#message-input').waitFor();
            const widths = [280, 320, 390, 480, 1366];
            for (const width of widths) {
                await ui.setViewportSize({ width, height: 900 });
                const name = trigger.locator('.wb-profile-name');
                assert.equal(await name.textContent(), user.name);
                assert.ok(await name.evaluate((item: HTMLElement) => item.clientWidth + 1 >=
                    (innerWidth < 320 ? Math.min(42, item.scrollWidth) : item.scrollWidth)), `Profile label is clipped at ${width}px`);
                assert.equal(await trigger.getAttribute('aria-label'), 'Menu utente · ' + user.name);
                await trigger.press('ArrowDown');
                assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['Viste personali', 'Esci']);
                assert.equal(await views.evaluate((item: HTMLElement) => item === document.activeElement), true);
                assert.equal(await menu.locator('.wb-profile-header strong').textContent(), user.name);
                await layout(ui, `profile-menu-${width}`);
                await ui.keyboard.press('Escape');
                assert.equal(await views.isVisible(), false);
                assert.equal(await trigger.evaluate((item: HTMLElement) => item === document.activeElement), true);
            }
            await ui.setViewportSize({ width: 320, height: 900 });
            const draft = await ui.locator('#message-input').inputValue();
            await ui.locator('#wb-toggle-sidebar').click();
            await ui.locator('#history-scopes [data-history-scope="team"]').click();
            await ui.locator('#history-scopes [data-history-scope="mine"]').click();
            await ui.locator('#history-scopes [data-history-scope="mine"][aria-pressed=true]').waitFor();
            await ui.locator('#close-navigation').click();
            assert.equal(await ui.locator('#message-input').inputValue(), draft);
            assert.equal(await ui.locator('#project-select').getAttribute('data-project-id'), project.id);

            await openSettings(ui, 'general');
            await ui.locator('#appearance-settings').click();
            await ui.locator('#appearance-theme').waitFor();
            await ui.keyboard.press('Escape');
            return { widths, displayName: true, keyboard: true, personalList: true, draftPreserved: true };
        } finally { await ui.close(); }
    });
    await check('personal-views-group-working-folders-without-changing-identity', async () => {
        const ui = await context.newPage();
        await ui.setViewportSize({width: 320, height: 900});
        observe(ui, 'personal-views');
        const openViews = async () => {
            await ui.locator('#wb-profile-menu summary').click();
            await ui.getByRole('menuitem', {name:'Viste personali'}).click();
            return ui.getByRole('dialog', {name:'Viste personali'});
        };
        try {
            await ui.goto(`${origin}/control#view=home`);
            const list = await openViews();
            await list.getByRole('button', {name:'Nuova vista'}).click();
            const edit = ui.getByRole('dialog', {name:'Nuova vista'});
            await edit.getByRole('textbox', {name:'Nome della vista'}).fill('Cooper');
            await edit.getByRole('checkbox', {name:project.name, exact:true}).check();
            await edit.getByRole('checkbox', {name:sshProject.name, exact:true}).check();
            await edit.getByRole('button', {name:'Salva vista'}).click();
            await list.getByRole('button', {name:'Cooper 2 cartelle', exact:true}).click();
            assert.deepEqual(new Set(await ui.locator('#native-start [data-start-project]').evaluateAll((buttons: HTMLElement[]) =>
                buttons.map(button => button.dataset.startProject))), new Set([project.id, sshProject.id]));
            assert.equal(await ui.locator('.wb-profile-name').textContent(), user.name);
            assert.equal(await ui.locator('#native-start .control-home-identity, #home-settings').count(), 0);
            await ui.locator(`#native-start [data-start-project="${project.id}"]`).click();
            const savedConversation = ui.waitForResponse((response: any) => response.url() === origin + '/api/me/position' &&
                response.request().method() === 'PATCH' && response.request().postDataJSON().conversationId === conversation.id);
            await ui.locator('#home-history').getByText(shortConversationTitle(conversation.title), {exact:true}).click();
            await ui.locator('#message-input').waitFor();
            const savedPosition = await savedConversation;
            assert.equal(savedPosition.status(), 200);
            assert.equal(await savedPosition.finished(), null);
            await ui.reload();
            const reopened = await openViews();
            await reopened.getByRole('button', {name:'Modifica vista «Cooper»'}).click();
            const modify = ui.getByRole('dialog', {name:'Modifica vista'});
            await modify.getByRole('checkbox', {name:sshProject.name, exact:true}).uncheck();
            await modify.getByRole('button', {name:'Salva vista'}).click();
            await reopened.getByRole('button', {name:'Cooper 1 cartella', exact:true}).waitFor();
            await reopened.getByRole('button', {name:'Modifica vista «Cooper»'}).click();
            await modify.getByRole('button', {name:'Elimina vista'}).click();
            await reopened.getByText('Raggruppa i progetti che usi insieme.').waitFor();
            return { width:320, savedFolders:2, persisted:true, updated:true, deleted:true, identityUnchanged:true };
        } finally { await ui.close(); }
    });
    await check('server-management-lists-registered-machines-once-at-all-widths', async () => {
        const ui = await context.newPage();
        observe(ui, 'registered-machines');
        const names = ['01-EVO-X3','02-EVO-X3','Server-Dev-RPC','Server-Prod-GPU','Server-VPS'];
        const longPath = '/home/' + 'single-unbroken-segment'.repeat(10);
        const registrations = names.map((label, index) => ({
            id: 'registration-' + index, machineKey: 'machine-' + index, targetId:'internal-target-' + index,
            label, kind: index ? 'ssh' : 'local', source:'configured', sshAlias:'internal-alias-' + index,
            rootPath:index === 3 ? longPath : '/home/user', state:'configured', version:1,
            memberIds:[], diagnostics:[], canBind:true, canBrowse:true, canManage:true,
        }));
        const duplicate = {...registrations[3], id:'older-registration', label:'Old GPU label', rootPath:longPath+'/workspaces'};
        await ui.route('**/api/workbench/servers', (route: any) => route.fulfill({ json:{
            servers:[duplicate,...registrations.toReversed()], canManage:true, sshSource:'coordinator',
        } }));
        const widths = [1440,768,480,320,297];
        try {
            await ui.goto(`${origin}/control#view=servers`, {waitUntil:'domcontentloaded'});
            const page = ui.locator('#page-view'), rows = page.locator('.wb-server-machine');
            await rows.first().waitFor();
            assert.equal(await rows.count(), names.length);
            for (const [i,name] of names.entries()) await rows.nth(i).getByText(name,{exact:true}).waitFor();
            assert.equal(await page.locator('[data-action="verify-server"]').count(), names.length);
            assert.doesNotMatch(await page.innerText(), /internal-(?:target|alias)|Old GPU label|Connessioni e alias|unused-fixture/);
            const row = rows.nth(3);
            await row.getByText(longPath,{exact:true}).waitFor();
            for (const width of widths) {
                await ui.setViewportSize({width,height:900});
                await layout(ui, `registered-machines-${width}`);
                const geometry = await row.evaluate((element: HTMLElement) => {
                    const box = element.getBoundingClientRect();
                    const range = document.createRange(); range.selectNodeContents(element.querySelector('code')!);
                    return {left:box.left,right:box.right,path:Array.from(range.getClientRects(),r=>({left:r.left,right:r.right})),
                        actions:Array.from(element.querySelectorAll('button'),button=>button.getBoundingClientRect()).filter(r=>r.width).map(r=>({left:r.left,right:r.right}))};
                });
                assert.ok(geometry.left >= -1 && geometry.right <= width+1);
                assert.ok(geometry.actions.length && geometry.path.length);
                for (const part of [...geometry.path,...geometry.actions]) assert.ok(part.left>=geometry.left-1 && part.right<=geometry.right+1, `Server row overflow at ${width}px`);
                if (width <= 480) assert.ok(geometry.path.length>1, `Registered root should wrap at ${width}px`);
            }
            return {widths, registeredMachines:names.length, registrationCount:registrations.length+1, distinctRows:true, containedActions:true};
        } finally { await ui.close(); }
    });
    await check('server-selection-gates-desktop-and-mobile-workbench-activities', async () => {
        const originalTeam = application!.config.workspaceTeamUserIds;
        application!.config.workspaceTeamUserIds = [user.id];
        const ui = await context.newPage();
        observe(ui, 'server-activity-rail');
        const widths = [1440,320];
        await ui.route('**/api/bootstrap*', async (route: any) => {
            const response = await route.fetch();
            const state = await response.json();
            state.workbenchFeatures.serverConversations = true;
            await route.fulfill({response,json:state});
        });
        const activities = () => ui.locator('#wb-activitybar button[data-activity], #wb-mobile-activities button[data-activity]');
        const assertLocked = async () => {
            const buttons = await activities().all();
            assert.equal(buttons.length,8);
            for (const button of buttons) {
                assert.ok(await button.isDisabled());
                assert.equal(await button.getAttribute('title'),'Scegli prima un server');
            }
            assert.ok(await ui.locator('#wb-toggle-sidebar').isDisabled());
            assert.equal(await ui.locator('#wb-toggle-sidebar').getAttribute('aria-expanded'),'false');
        };
        try {
            for (const width of widths) {
                await ui.setViewportSize({width,height:800});
                await ui.goto(`${origin}/control#view=home`, {waitUntil:'domcontentloaded'});
                const server = ui.locator('#native-start .server-directory-list [data-start-server]:enabled:not([data-start-server="archive"])').first();
                await server.waitFor({state:'visible'});
                await assertLocked();
                await ui.keyboard.press('Control+b');
                await ui.keyboard.press('Control+Shift+e');
                await assertLocked();
                await layout(ui,`activity-rail-unselected-${width}`);
                await server.press('Enter');
                await ui.locator('#native-start #home-new-conversation').waitFor();
                await ui.locator('#workbench-loading').waitFor({state:'hidden',timeout:8500});
                assert.ok(expectedOfflineFixture.some(item=>item.page==='server-activity-rail' && item.url.includes('/tree?')),
                    'The unreachable fixture must have been contacted during server preparation');
                for (const bar of ['#wb-activitybar','#wb-mobile-activities']) {
                    for (const activity of ['explorer','git','terminal','conversations']) {
                        assert.ok(await ui.locator(`${bar} [data-activity="${activity}"]`).isEnabled());
                    }
                    assert.equal(await ui.locator(`${bar} [data-activity="git"]`).getAttribute('title'),'Git');
                }
                assert.ok(await ui.locator('#wb-toggle-sidebar').isEnabled());
                await layout(ui,`activity-rail-selected-${width}`);
                await ui.locator('#wb-toggle-sidebar').click();
                assert.equal(await ui.locator('#wb-toggle-sidebar').getAttribute('aria-expanded'),'true');
                if (width <= 720) await ui.keyboard.press('Escape');
                await ui.locator('#open-home').click();
                await server.waitFor({state:'visible'});
                await assertLocked();
            }
            return {widths, gatedActivities:4, shortcutsBlocked:true, unlocksOnServerSelection:true, relocksOnHome:true};
        } finally { application!.config.workspaceTeamUserIds = originalTeam; await ui.close(); }
    });
    await check('settings-are-scoped-to-app-folder-and-conversation', async () => {
        const ui = await context.newPage();
        observe(ui, 'scoped-settings');
        const widths = [1440, 320, 297];
        const localTarget = { id:'qa-workspace-local', kind:'local' as const, nodeId:'strix01', workspaceRoot:directory, commands:[] };
        application!.config.targets.push(localTarget);
        const draftProject = application!.store.put<Project>('project', {
            ...project, id:'qa-chat-removal', name:'Verifica eliminazione chat', targetId:localTarget.id, workspace:'checkout',
        });
        const lastChat = application!.store.put<Conversation>('conversation', {
            id: 'qa-chat-removal-last', ownerId: user.id, projectId: draftProject.id, title: 'Ultima conversazione',
            createdAt: now(), updatedAt: now(), messages: [],
        });
        const projectDocument = application!.knowledge.addArtifact(user,draftProject.id,'documento-del-progetto.md','Documento di progetto');
        const privateName = 'bozza-della-chat.md';
        let privateId: string | undefined;
        try {
            await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${conversation.id}`);
            const folder = ui.locator('#folder-options-trigger');
            const settings = ui.locator('#app-settings');
            const chat = ui.getByRole('button', { name:'Impostazioni chat', exact:true });
            for (const width of widths) {
                await ui.setViewportSize({ width, height: 720 });
                assert.equal(await ui.locator('.topbar #quick-connect, .sidebar [data-view], .composer #mission-settings').count(), 0);
                for (const [locator, icon] of [[settings, 'settings'], [folder, 'folder']] as const)
                    assert.equal(await locator.locator('svg').getAttribute('data-icon'), icon);
                await checkChatSettingsControl(chat);
                await checkChatSettingsContrast(chat);
                await layout(ui, `conversation-settings-button-${width}`);
                assert.ok(await folder.isHidden());
                await checkWorkspaceContext(ui, 'missing', project.name, 'Nessuna cartella collegata');
                await ui.locator('#view-back').click();
                await checkWorkspaceContext(ui, 'missing', project.name, 'Nessuna cartella collegata');
                const summary = ui.locator('.control-home-location');
                assert.equal(await summary.locator('.control-home-project-name').innerText(), project.name);
                await checkRecordLayout(summary);
                const summaryDetails = await openRecordDetails(ui, summary);
                assert.equal((await readRecordDetails(summaryDetails)).Macchina, 'Nessuna cartella collegata');
                await ui.keyboard.press('Escape');
                await summaryDetails.waitFor({state:'hidden'});
                await checkRecordLayout(ui.locator('#home-history .history-row').first());
                const [card, create] = await Promise.all([summary.boundingBox(), ui.locator('#home-new-conversation').boundingBox()]);
                assert.ok(card && create && Math.abs(card.x-create.x)<=1 && Math.abs(card.width-create.width)<=1);
                assert.ok(await chat.isHidden());
                await folder.press('Enter');
                const panel = ui.locator('#folder-options-panel');
                await panel.getByRole('button', { name: 'Agenti' }).waitFor();
                for (const view of ['agents', 'journey', 'knowledge', 'releases', 'workspace'])
                    assert.equal(await panel.locator(`[data-view="${view}"]`).isVisible(), true);
                const box = await panel.boundingBox();
                assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= 720);
                await layout(ui, `folder-options-${width}`);
                await ui.keyboard.press('Escape');
                assert.equal(await panel.isVisible(), false);
                assert.equal(await folder.evaluate((item: HTMLElement) => item === document.activeElement), true);
                await ui.locator(`#home-history [data-conversation-id="${conversation.id}"]`).click();
                assert.ok(await folder.isHidden());
                await chat.press('Enter');
                const conversationSettings = ui.getByRole('dialog', { name: 'Impostazioni della conversazione' });
                await conversationSettings.locator('#conversation-visibility').waitFor();
                assert.equal(await conversationSettings.locator('#mission-settings').isVisible(), true);
                assert.equal(await conversationSettings.locator('[data-view], #quick-connect, #context-info').count(), 0);
                assert.equal(await ui.locator('[data-conversation-options]').count(), 0);
                await layout(ui, `conversation-settings-${width}`);
                await ui.keyboard.press('Escape');
                await conversationSettings.waitFor({state:'detached'});
                await ui.locator('#chat-options:focus-visible').waitFor();
            }
            await openSettings(ui, 'models');
            await checkWorkspaceContext(ui, 'missing', project.name, 'Nessuna cartella collegata');
            await layout(ui, 'workspace-context-app-settings-297');
            assert.equal(await folder.isVisible(), false);
            assert.equal(await chat.isVisible(), false);
            assert.equal(await ui.locator('#settings-models').getByRole('button', {name:'Quote e priorità',exact:true}).count(), 0);
            await navigate(ui, 'connections');
            assert.equal(await ui.locator('#page-view #quick-connect').isVisible(), true);
            assert.equal(await ui.locator('#settings-project').count(), 0);

            await ui.locator('#open-home').click();
            await ui.locator('#workspace-context').waitFor({state:'hidden'});
            await ui.locator(`#native-start [data-start-project="${draftProject.id}"]`).click();
            await ui.locator(`#home-history [data-conversation-id="${lastChat.id}"]`).click();
            await ui.getByRole('heading', { name: lastChat.title, exact: true }).waitFor();
            const picker = ui.getByRole('dialog',{name:'Allega file',exact:true});
            await ui.locator('#attach-file').click();
            const [chooser] = await Promise.all([
                ui.waitForEvent('filechooser'), picker.getByRole('button',{name:'Scegli file…',exact:true}).click(),
            ]);
            const uploaded = ui.waitForResponse((response:any)=>response.url().endsWith('/api/artifacts')
                && response.request().method()==='POST');
            await chooser.setFiles({name:privateName,mimeType:'text/markdown',buffer:Buffer.from('Bozza per una sola chat')});
            const attachment = await (await uploaded).json();
            privateId = attachment.id;
            assert.equal(attachment.attachmentScope,'chat');
            assert.equal(attachment.conversationId,lastChat.id);
            await ui.locator('#attachments-preview .attachment-chip').filter({hasText:privateName}).waitFor();
            await ui.waitForFunction(async ({path,id}:{path:string;id:string})=>{
                const draft = await (await fetch(path)).json();
                return draft.attachmentIds?.includes(id);
            },{path:`/api/projects/${draftProject.id}/drafts/${lastChat.id}`,id:privateId});
            await chat.click();
            await ui.getByRole('button', {name:'Elimina conversazione', exact:true}).click();
            const deleted = ui.waitForResponse((response: any) => response.url().endsWith(`/api/conversations/${lastChat.id}`) && response.request().method() === 'DELETE');
            await ui.getByRole('button', {name:'Conferma eliminazione', exact:true}).click();
            assert.ok((await deleted).ok());
            await ui.getByRole('heading', { name: 'Nuova conversazione', exact: true }).waitFor();
            await checkWorkspaceContext(ui, 'local', draftProject.name, 'Locale sul coordinator', path.join(directory, 'checkout'));
            assert.equal(await ui.locator('#attachments-preview .attachment-chip').count(),0);
            await ui.locator('#attach-file').click();
            await picker.waitFor();
            assert.equal(await picker.getByText(privateName,{exact:true}).count(),0);
            assert.equal(await picker.getByText(projectDocument.name,{exact:true}).count(),1);
            await ui.keyboard.press('Escape');
            await picker.waitFor({state:'detached'});
            assert.ok(await chat.isVisible());
            assert.ok(await folder.isHidden());
            await chat.press('Enter');
            const draftSettings = ui.getByRole('dialog', { name: 'Impostazioni della conversazione' });
            await draftSettings.getByRole('button', { name:'Scegli un modello' }).waitFor();
            assert.equal(await draftSettings.locator('#export-conversation, [data-view]').count(), 0);
            return { widths, keyboardDismissal: true, exactScopes: true, persistentProjectAndLocation: true,
                iconOnly: true, iconContrastInBothThemes: true, draftSettingsAfterLastDeletion: true,
                attachmentClearedAfterDeletion: true, hiddenAfterDeletion: true, projectDocumentRetained: true };
        } finally {
            await ui.close();
            application!.knowledge.removeArtifact(user,projectDocument.id);
            if (privateId && application!.store.get('artifact',privateId)) application!.knowledge.removeArtifact(user,privateId);
            application!.store.remove('project', draftProject.id);
            application!.config.targets.splice(application!.config.targets.indexOf(localTarget), 1);
        }
    });
    await check('personal-and-team-chat-views-follow-sharing-in-real-time', async () => {
        const readerContext = await browser.newContext({ viewport: { width: 320, height: 900 }, locale: 'it-IT' });
        const reader = await readerContext.newPage();
        observe(reader, 'team-conversations');
        const sharing = page.locator('#conversation-visibility'), home = reader.locator('#native-start');
        const empty = home.locator('#home-history .empty'), matchingChat = (parent: any) => parent.locator('[data-conversation-id="qa-conversation"]');
        let published = false;
        try {
            await reader.goto(origin + '/control', { waitUntil: 'domcontentloaded' });
            await reader.getByPlaceholder('Chiave personale del gateway').fill(colleague.token);
            await reader.locator('.login-dialog').getByRole('button', { name: 'Accedi', exact: true }).click();
            await home.locator(`[data-start-project="${project.id}"]`).click();
            const mine = home.getByRole('button', { name: 'Le mie chat' }), team = home.getByRole('button', { name: 'Chat del team' });
            assert.equal(await mine.getAttribute('aria-pressed'), 'true');
            await team.click();
            await empty.filter({ hasText: 'Nessuna chat condivisa' }).waitFor();
            await layout(reader, 'chat-scopes-320');

            await page.locator('#chat-options').click();
            assert.match(await sharing.innerText(), /Privata/);
            await sharing.click();
            await page.getByRole('button', { name: 'Condividi con il progetto' }).click();
            published = true;
            const sharedChat = matchingChat(home);
            await sharedChat.waitFor();
            const details = await openRecordDetails(reader, recordRow(sharedChat));
            const fields = await readRecordDetails(details);
            assert.equal(fields.Autore, user.name);
            assert.equal(fields.Visibilità, 'Condivisa col progetto');
            await reader.keyboard.press('Escape');
            await details.waitFor({state:'hidden'});
            await mine.click();
            await sharedChat.waitFor({ state: 'detached' });
            await team.click();
            await sharedChat.click();
            await reader.locator('#messages .message-author').filter({ hasText: 'Operatore QA' }).waitFor();
            assert.equal(await reader.locator('#message-input').isVisible(), false);
            await page.locator('#chat-options').click();
            await sharing.click();
            await page.getByRole('button', { name: 'Rendi privata' }).click();
            await reader.locator('#messages').getByText('fixture di interfaccia', { exact: false }).waitFor({ state: 'detached' });
            published = false;
            return { width: 320, startsInPersonalArchive: true, authorVisible: true, readOnlyTeamView: true, liveRevocation: true };
        } finally {
            if (published) {
                const chat = application!.bootstrap(user).conversations.find(item => item.id === conversation.id);
                if (chat?.visibility === 'project') await page.request.patch(origin + '/api/conversations/' + conversation.id + '/visibility',
                    { data: { visibility: 'private', expectedRevision: chat.visibilityRevision } });
            }
            await readerContext.close();
        }
    });
    await check('share-note-action-padding-and-counter', async () => {
        const viewport = page.viewportSize()!;
        const dialog = page.locator('dialog').filter({ has: page.locator('.share-note-actions') });
        const sizes: unknown[] = [];
        try {
            for (const width of [320, 480, 1366]) {
                await page.setViewportSize({ width, height: 900 });
                await page.locator('.message.assistant button.message-share').first().click();
                await dialog.locator('textarea').fill('x'.repeat(2080));
                const footer = dialog.locator('.share-note-actions');
                assert.equal(await footer.locator('small').innerText(), '2080 / 8000');
                const measurements = await footer.evaluate((row: HTMLElement) => {
                    const count = row.querySelector('small')!, button = row.querySelector('button')!;
                    const rowBox = row.getBoundingClientRect(), countBox = count.getBoundingClientRect(), buttonBox = button.getBoundingClientRect();
                    const style = getComputedStyle(button);
                    return { gap: buttonBox.left - countBox.right, bottom: buttonBox.bottom - countBox.bottom, end: rowBox.right - buttonBox.right,
                        leftPadding: parseFloat(style.paddingLeft), topPadding: parseFloat(style.paddingTop), height: buttonBox.height };
                });
                assert.ok(measurements.gap >= 12 && measurements.end <= 1, JSON.stringify(measurements));
                assert.ok(measurements.leftPadding >= 12 && measurements.topPadding >= 5 && measurements.height >= 36, JSON.stringify(measurements));
                assert.ok(measurements.bottom >= 0 && measurements.bottom < measurements.height);
                await layout(page, `share-note-${width}`);
                sizes.push({ width, ...measurements });
                await page.keyboard.press('Escape');
                await dialog.waitFor({ state: 'detached' });
            }
        } finally { if (await dialog.isVisible()) await page.keyboard.press('Escape'); await page.setViewportSize(viewport); }
        return { sizes, publishedNotes: 0 };
    });
    await check('activity-rail-aligns-with-secondary-header', async () => {
        const ui = await context.newPage();
        const sizes = [];
        try {
            await ui.goto(`${origin}/control#project=${project.id}&conversation=${conversation.id}&view=control`);
            await ui.locator('#chat-options').waitFor({state:'visible'});
            const rail = ui.locator('#wb-activitybar');
            for (const width of [1440, 680, 620, 320]) {
                await ui.setViewportSize({width,height:800});
                await settled(ui);
                if (width <= 620) {
                    assert.equal(await rail.isVisible(), false);
                    assert.equal(await ui.locator('#wb-toggle-sidebar').isVisible(), true);
                    continue;
                }
                const metrics = await rail.evaluate((element: HTMLElement) => {
                    const first = element.querySelector<HTMLElement>('[data-activity="conversations"]')!;
                    const header = document.querySelector<HTMLElement>('.topbar')!;
                    const footerToggle = document.querySelector<HTMLElement>('#wb-statusbar > #wb-toggle-sidebar')!;
                    const button = first.getBoundingClientRect();
                    const bar = header.getBoundingClientRect();
                    return {
                        startOffset: button.top - bar.top,
                        endOffset: button.bottom - bar.bottom,
                        border: getComputedStyle(element).borderInlineEndWidth,
                        footerOffset: element.getBoundingClientRect().right - footerToggle.getBoundingClientRect().right,
                    };
                });
                assert.deepEqual(metrics, {startOffset:0,endOffset:0,border:'1px',footerOffset:0}, `${width}px`);
                const contrasts = await checkSeparatorContrast(rail, 'borderInlineEndColor');
                sizes.push({width,...metrics,contrasts});
                await layout(ui, `activity-rail-${width}`);
            }
            return {sizes};
        } finally { await ui.close(); }
    });
    await check('select-menus-follow-their-fields-and-wrap-long-options', async () => {
        const ui = await context.newPage();
        const label = 'aireward-llm · RTX 3090';
        const longPath = '/home/funboy/yed1z-workspaces/' + 'a'.repeat(95);
        const hosts = [
            {id:'configured:qa-ssh', targetId:'qa-ssh', label:'02-EVO-X3', rootPath:'/projects', kind:'ssh', canBrowse:true, canBind:true},
            {id:'configured:qa-long', targetId:'qa-long', label, rootPath:longPath, kind:'ssh', canBrowse:true, canBind:true},
        ];
        await ui.route('**/api/workbench/servers', (route: any) => route.fulfill({ json:{servers:hosts} }));
        await ui.route('**/api/workbench/servers/*/repositories', (route: any) => route.fulfill({ json:{
            entries:[{name:'Repository di prova', path:'/projects/repo', kind:'directory'}], rootPath:'/projects',
        } }));
        const layouts = [];
        try {
            for (const width of [320, 1366]) {
                await ui.setViewportSize({width,height:720});
                await ui.goto(`${origin}/control#project=${sshProject.id}&view=control`);
                await ui.waitForFunction((id: string) => document.querySelector<HTMLElement>('#project-select')?.dataset.projectId === id, sshProject.id);
                if (width <= 620 && !await ui.locator('#navigation-sidebar').isVisible()) await ui.locator('#wb-toggle-sidebar').click();
                await ui.locator('[data-activity="git"]:visible').click();
                const server = ui.locator('#wb-context-panel select[aria-label="Server dei repository"]');
                const longOption = server.locator('option[value="configured:qa-long"]');
                await longOption.waitFor({state:'attached'});
                const git = await checkSelectMenu(server);
                assert.ok(git.heights[1] > git.heights[0], JSON.stringify(git));
                await layout(ui, `select-git-server-${width}`);
                await ui.keyboard.press('Escape');
                assert.equal(await server.evaluate((el: HTMLSelectElement) => el === document.activeElement && !el.matches(':open')), true);
                assert.equal(await server.inputValue(), hosts[0]!.id);
                await checkSelectMenu(server);
                const requested = ui.waitForRequest((request: any) => request.url().endsWith('/configured%3Aqa-long/repositories'));
                await longOption.click();
                await requested;
                assert.equal(await server.inputValue(), hosts[1]!.id);
                assert.equal(await server.locator('selectedcontent').innerText(), `${label} · ${longPath}`);
                assert.ok(await server.evaluate((el: HTMLSelectElement) => el.scrollWidth <= el.clientWidth + 1));

                await openSettings(ui, 'general');
                const language = ui.locator('#settings-language');
                const settings = await checkSelectMenu(language);
                await ui.keyboard.press('Escape');
                await ui.locator('#appearance-settings').click();
                const theme = ui.locator('#appearance-theme');
                const dialog = await checkSelectMenu(theme);
                await ui.keyboard.press('Escape');
                assert.ok(await ui.locator('.appearance-dialog[open]').isVisible());
                await ui.keyboard.press('Escape');
                layouts.push({width,git,settings,dialog});
            }
            return {layouts, keyboardDismissal:true, serverSelection:true};
        } finally { await ui.close(); }
    });
    await check('sidebar-account-stays-below-long-repository-list', async () => {
        const sidebarPage = await context.newPage();
        observe(sidebarPage, 'sidebar-scroll');
        const entries = Array.from({ length: 36 }, (_, index) => ({ name: `repo-${index + 1}`, path: `/projects/repo-${index + 1}`, kind: 'directory' }));
        await sidebarPage.route('**/api/workbench/servers', (route: any) => route.fulfill({ json: { servers: [{
            id: 'configured:qa-ssh', targetId: 'qa-ssh', label: 'Server QA', rootPath: '/projects', kind: 'ssh', canBrowse: true, canBind: true,
        }] } }));
        await sidebarPage.route('**/api/workbench/servers/*/repositories', (route: any) =>
            route.fulfill({ json: { entries, rootPath: '/projects' } }));
        try {
            for (const width of [1366, 390]) {
                await sidebarPage.setViewportSize({ width, height: 660 });
                await sidebarPage.goto(`${origin}/control#project=${sshProject.id}&view=control`, { waitUntil: 'domcontentloaded' });
                await sidebarPage.waitForFunction((id: string) => document.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId === id, sshProject.id);
                const sidebar = sidebarPage.locator('#navigation-sidebar');
                if (width <= 720 && !await sidebar.isVisible()) await sidebarPage.locator('#wb-toggle-sidebar').click();
                const activities = width <= 720 ? '#wb-mobile-activities' : '#wb-activitybar';
                await sidebarPage.locator(`${activities} [data-activity="git"]`).click();
                const lastRepository = sidebar.locator('.wb-repository').last();
                await lastRepository.waitFor();
                assert.equal(await sidebar.locator('.wb-repository').count(), entries.length);
                const search = sidebar.getByRole('searchbox', { name: 'Cerca repository' });
                const refresh = sidebar.getByRole('button', { name: 'Aggiorna repository' });
                await layout(sidebarPage, `git-search-${width}`);
                const [field, icon, panel] = await Promise.all([search.boundingBox(), refresh.boundingBox(), sidebar.locator('#wb-context-panel').boundingBox()]);
                assert.ok(field && icon && panel && field.x + field.width < icon.x
                    && Math.abs(field.y - icon.y) <= 1 && Math.abs(field.height - icon.height) <= 1
                    && Math.abs(panel.x + panel.width - icon.x - icon.width) <= 1, JSON.stringify({ width, field, icon, panel }));
                await search.fill('repo-36');
                assert.equal(await sidebar.locator('.wb-repository').count(), 1);
                await search.press('Tab');
                assert.ok(await refresh.evaluate((node: HTMLElement) => node === document.activeElement));
                const reloaded = sidebarPage.waitForResponse('**/api/workbench/servers/*/repositories');
                await sidebarPage.keyboard.press('Enter');
                await reloaded;
                await lastRepository.waitFor();
                assert.equal(await search.inputValue(), 'repo-36');
                assert.equal(await sidebar.locator('.wb-repository').count(), 1);
                await search.fill('');
                assert.equal(await sidebar.locator('.wb-repository').count(), entries.length);
                await lastRepository.locator('button').focus();
                await settled(sidebarPage);
                assert.ok(await sidebar.locator('.sidebar-content').evaluate((node: HTMLElement) => node.scrollTop > 0));
                assert.equal(await sidebar.evaluate((node: HTMLElement) => node.scrollTop), 0);
                assert.ok(await lastRepository.locator('button').evaluate((button: HTMLElement) => {
                    const box = button.getBoundingClientRect();
                    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
                }));
                assert.equal(await sidebar.locator('#user-action').count(), 0);

            }
            return { widths: [1366, 390], repositories: entries.length, inlineSearchRefresh: true, retainedFilter: true };
        } finally { await sidebarPage.close(); }
    });
    await check('composer-commands-and-prompt-history', async () => {
        const input = page.locator('#message-input'), options = page.locator('#composer-commands');
        const callsBefore = modelCalls;
        await input.focus();
        await input.press('ArrowUp');
        assert.equal(await input.inputValue(), conversation.messages[0]!.text);
        await input.press('ArrowDown');
        assert.equal(await input.inputValue(), '');
        assert.equal(await page.locator('#composer #web-search, #composer [data-icon="globe"]').count(), 0);
        await page.locator('#attach-file').focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.locator('#model-picker').evaluate((node: HTMLElement) => node === document.activeElement), true);
        await input.fill('Mi cerchi le docs ufficiali di OpenTelemetry?');
        assert.equal(await page.locator('#send').isEnabled(), true);
        await input.fill('/');
        await options.waitFor({state:'visible'});
        assert.equal(await options.getByRole('option').count(), 6);
        assert.equal(await options.locator('#composer-commands-studio').count(), 1);
        await input.press('ArrowDown');
        assert.equal(await input.getAttribute('aria-activedescendant'), 'composer-commands-context');
        const box = await options.boundingBox();
        assert.ok(box && box.width > 0 && box.height > 0 && box.y >= 0);
        await input.press('Escape');
        assert.equal(await input.inputValue(), '/');
        assert.ok(await options.isHidden());
        await input.fill('/mo');
        await input.press('Enter');
        await page.locator('.model-choice-dialog[open]').waitFor({state:'visible'});
        await page.keyboard.press('Escape');
        assert.equal(await input.inputValue(), '');
        assert.equal(modelCalls, callsBefore);
        await input.fill('/status');
        await input.press('Enter');
        const status = page.locator('.chat-status-dialog[open]');
        await status.locator('.status-account').first().waitFor({state:'visible'});
        await status.locator('.status-refresh').click();
        await page.keyboard.press('Escape');
        assert.equal(await input.inputValue(), '');
        assert.equal(modelCalls, callsBefore);
        return {keyboard:true, options:6, studio:true, status:true, editableRecall:true, writtenSearchReady:true, modelCalls:modelCalls-callsBefore};
    });
    await check('composer-grows-to-three-times-then-scrolls-within-the-field', async () => {
        const chat = application!.store.put<Conversation>('conversation', {...conversation, id:'qa-composer-growth', messages:[]});
        const sizes: unknown[] = [];
        try {
            for (const fallback of [false, true]) {
                const editor = await context.newPage();
                observe(editor, fallback ? 'composer-growth-fallback' : 'composer-growth');
                try {
                    if (fallback) await editor.addInitScript(() => {
                        const supports = CSS.supports.bind(CSS);
                        CSS.supports = ((property: string, value?: string) => property === 'field-sizing' ? false : value === undefined ? supports(property) : supports(property, value)) as typeof CSS.supports;
                    });
                    await editor.goto(`${origin}/control#view=control&project=${project.id}&conversation=${chat.id}`);
                    const input = editor.locator('#message-input');
                    await input.waitFor();
                    if (fallback) await editor.addStyleTag({ content:'#message-input { field-sizing: fixed !important; }' });
                    for (const [width, height] of fallback ? [[400, 900]] : [[1440, 900], [320, 900], [280, 450], [320, 340]]) {
                        await editor.setViewportSize({width, height});
                        await input.fill('');
                        const empty = (await input.boundingBox())!.height;
                        await input.fill('Una riga');
                        const base = (await input.boundingBox())!.height;
                        await input.fill('Prima riga\nSeconda riga\nTerza riga\nQuarta riga');
                        const expanded = (await input.boundingBox())!.height;
                        assert.ok(expanded > base && expanded < 3 * base, `Unexpected growth at ${width}×${height}: ${base} → ${expanded}`);
                        const longText = Array.from({length:80}, (_, index) => `Riga ${index + 1} della bozza`).join('\n');
                        await input.fill(longText);
                        const capped = (await input.boundingBox())!.height;
                        assert.ok(capped >= expanded && capped <= 3 * base + 1, `Unexpected cap at ${width}×${height}: ${base} → ${expanded} → ${capped}`);
                        if (height >= 900) assert.ok(Math.abs(capped - 3 * base) <= 1);
                        const measurements = await input.evaluate((field: HTMLTextAreaElement) => {
                            const rect = field.form!.querySelector('#send')!.getBoundingClientRect();
                            return { scrolling: field.scrollHeight > field.clientHeight, toolbarReachable: rect.y >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth };
                        });
                        assert.deepEqual(measurements, {scrolling:true,toolbarReachable:true});
                        await input.press('Control+Home');
                        assert.equal(await input.evaluate((field: HTMLTextAreaElement) => field.selectionStart), 0);
                        await input.hover();
                        await editor.mouse.wheel(0, -2000);
                        await editor.waitForFunction(() => document.querySelector('#message-input')?.scrollTop === 0);
                        await input.press('Control+End');
                        assert.ok(await input.evaluate((field: HTMLTextAreaElement) => field.scrollTop > 0 && field.selectionEnd === field.value.length && document.activeElement === field));
                        assert.equal(await input.inputValue(), longText);
                        await input.fill('');
                        const cleared = (await input.boundingBox())!.height;
                        assert.ok(Math.abs(cleared - empty) <= 1, `Unexpected empty height at ${width}×${height}: ${empty} → ${cleared}`);
                        sizes.push({width,height,base,expanded,capped,fallback});
                    }
                } finally { await editor.close(); }
            }
        } finally { application!.store.remove('conversation', chat.id); }
        return { sizes, cursorAndInternalScroll:true, toolbarReachable:true, modelCalls:0 };
    });
    const originalUrl=page.url(),originalViewport=page.viewportSize(),originalLanguage=await page.locator('html').getAttribute('lang');
    const sshContextRequests:Array<{path:string;method:string}>=[];
    const watchWorkspaceRequests=(request:any)=>{
        const url=new URL(request.url());
        if(url.pathname==='/api/targets/qa-ssh/inspect-ssh' || url.pathname===`/api/projects/${sshProject.id}` && !['GET','HEAD'].includes(request.method()))
            sshContextRequests.push({path:url.pathname,method:request.method()});
    };
    page.on('request',watchWorkspaceRequests);
    try{
        for(const language of ['it','en'] as const)for(const width of [320,480,1440])await check(`server-workspace-${language}-${width}`,async()=>{
            await page.setViewportSize({width,height:900});
            // Set the reload target without also navigating the previous document.
            await page.evaluate((id: string) => history.replaceState(history.state, '', '#project=' + id + '&view=control'), sshProject.id);
            const [savedPosition] = await Promise.all([
                page.waitForResponse((response: any) => response.url() === origin + '/api/me/position' &&
                    response.request().method() === 'PATCH' && response.request().postDataJSON().projectId === sshProject.id &&
                    response.request().postDataJSON().view === 'control'),
                page.reload({waitUntil:'domcontentloaded'}),
            ]);
            assert.equal(savedPosition.status(), 200);
            const position = application!.store.get<{projectId:string; view:string}>('ui-position', 'position_' + user.id);
            assert.equal(position?.projectId, sshProject.id); assert.equal(position?.view, 'control');
            await page.waitForFunction((projectId:string)=>document.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId===projectId,sshProject.id);
            await switchLanguage(page,language);
            await checkWorkspaceContext(page, 'ssh', sshProject.name, 'SSH', '/projects/team/Eliza/nested-checkout');
            const welcomeCard = page.locator('#messages .welcome');
            await welcomeCard.waitFor({state:'visible'});
            assert.equal((await welcomeCard.innerText()).includes(sshProject.name), false);
            const welcome = await welcomeCard.boundingBox();
            const composer = await page.locator('#composer').boundingBox();
            assert.ok(welcome && composer && Math.abs(welcome.x - composer.x) <= 1 && Math.abs(welcome.width - composer.width) <= 1,
                `The empty chat and composer should share their edges: ${JSON.stringify({welcome,composer})}`);
            if (width <= 480) {
                assert.equal(await page.locator('.topbar #show-team').isVisible(),false);
                assert.ok(await page.locator('#wb-toggle-team').isHidden());
            }
            const path = page.locator('#wb-statusbar .wb-path-status');
            assert.equal(await path.getAttribute('title'), '/projects/team/Eliza/nested-checkout');
            const serverName=application!.config.nodes.find(node=>node.id==='strix02')!.label;
            assert.match(await page.locator('#wb-statusbar .wb-remote-status').innerText(),/SSH/);
            assert.ok((await page.locator('#wb-statusbar .wb-remote-status').innerText()).includes(serverName));
            assert.ok(await page.locator('#agent-drawer').isHidden());
            await layout(page,`server-workspace-chat-${language}-${width}`);
            // Persist the initial route with a real draft before reloading this fixture
            // at other widths. A pending debounced PUT would be cancelled by reload.
            if (language === 'it' && width === 320) {
                for (const text of ['Bozza di prova per la cartella SSH', '']) {
                    const saved = page.waitForResponse((response:any) =>
                        response.url() === origin + `/api/projects/${sshProject.id}/drafts/new` &&
                        response.request().method() === 'PUT' && response.request().postDataJSON().text === text);
                    await page.locator('#message-input').fill(text);
                    const response = await saved;
                    assert.equal(response.status(),200);
                    assert.equal((await response.json()).text,text);
                }
            }
            await page.locator('#view-back').click();
            await checkWorkspaceContext(page, 'ssh', sshProject.name, 'SSH', '/projects/team/Eliza/nested-checkout');
            const location = page.locator('.control-home-location');
            await checkRecordLayout(location);
            const details = await openRecordDetails(page, location);
            const fields = await readRecordDetails(details);
            assert.equal(fields[language === 'it' ? 'Macchina' : 'Machine'], serverName);
            assert.equal(fields[language === 'it' ? 'Percorso' : 'Path'], '/projects/team/Eliza/nested-checkout');
            await page.keyboard.press('Escape');
            await details.waitFor({state:'hidden'});
            await layout(page,`server-workspace-home-${language}-${width}`);
            await page.locator('#folder-options-trigger').press('Enter');
            await page.locator('#folder-options-panel [data-view="workspace"]').press('Enter');
            const execution=page.locator('.workspace-execution');await execution.waitFor({state:'visible'});
            await checkWorkspaceContext(page, 'ssh', sshProject.name, 'SSH', '/projects/team/Eliza/nested-checkout');
            assert.equal(await page.locator('#wb-toggle-team').getAttribute('aria-expanded'), 'false');
            assert.equal(await execution.getByRole('button',{name:language==='en'?'Configure workspace':'Configura workspace',exact:true}).count(),0);
            const workspaceMenu=page.locator('#folder-options-trigger');
            await workspaceMenu.press('Enter');
            await page.locator('#project-settings').press('Enter');
            const dialog=page.getByRole('dialog');await dialog.waitFor({state:'visible'});
            const executionFields = dialog.locator('summary').filter({hasText:language==='en'?/^Server and folder$/u:/^Server e cartella$/u});
            if (!await executionFields.evaluate((summary: HTMLElement) => (summary.parentElement as HTMLDetailsElement).open)) await executionFields.press('Enter');
            assert.equal(await dialog.getByLabel(language==='en'?'Execution machine':'Macchina di esecuzione').inputValue(),'qa-ssh');
            assert.equal(await dialog.getByLabel(language==='en'?'Relative directory on server':'Cartella relativa sul server').inputValue(),'team/Eliza/nested-checkout');
            assert.ok((await dialog.innerText()).includes(language==='en'?'No verification recipes configured on this server.':'Nessuna ricetta di verifica configurata su questo server.'));
            await layout(page,`server-workspace-settings-${language}-${width}`);
            await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
            assert.equal(await workspaceMenu.evaluate((button:HTMLElement)=>button===document.activeElement),true);
            assert.ok((await execution.innerText()).includes('/projects/team/Eliza/nested-checkout'));
            await page.getByText(language==='en'?'Verify the server machine identity before using remote Git.':'Verifica l’identità fisica del server prima di usare Git remoto.',{exact:true}).waitFor();
            assert.ok(await page.locator('.workspace-git summary').filter({hasText:language==='en'?'Accounts for Git sync':'Account per la sincronizzazione'}).count());
            assert.equal(await page.locator('.workspace-git button:visible').filter({hasText:/Clona nella cartella|Clone into empty|Ricevi · fast-forward|Pubblica commit/}).count(),0);
            await layout(page,`server-workspace-panel-${language}-${width}`);
            const gitOverview = page.locator('.workspace-git .git-overview');
            await checkPanelPair(gitOverview, width === 1440);
            const repository = gitOverview.locator('.git-repository');
            const repoTools = repository.locator('.git-row .git-actions');
            for (const name of language === 'en' ? ['Browse repositories','Refresh status'] : ['Sfoglia repository','Aggiorna stato']) {
                assert.equal(await repoTools.getByRole('button',{name,exact:true}).count(),1);
            }
            const accounts = repository.locator('.git-accounts > details');
            assert.equal(await accounts.count(),1);
            for (const header of await page.locator('.workspace-git .git-row').all()) {
                const row = await header.boundingBox();
                const title = await header.locator('h2').boundingBox();
                const actions = await header.locator('.git-actions').boundingBox();
                assert.ok(row && title && actions && title.x + title.width <= actions.x &&
                    Math.abs(actions.x + actions.width - row.x - row.width) <= 1 &&
                    Math.abs(title.y + title.height/2 - actions.y - actions.height/2) <= 1,
                    'Workspace actions align with the title at the right edge, even in narrow panels');
            }
            if (width === 1440) {
                const commands = execution.locator('summary');
                const left = await commands.boundingBox(), right = await accounts.locator(':scope > summary').boundingBox();
                assert.ok(left && right && Math.abs(left.y - right.y) <= 1, 'Commands and Git accounts share a baseline');
                const before = await execution.boundingBox();
                await commands.click();
                const after = await execution.boundingBox();
                assert.ok(before && after && after.height > before.height, 'Expanding commands grows the paired row');
                await checkPanelPair(gitOverview, true);
                await commands.click();
            }
            if (await accounts.getAttribute('open') === null) await accounts.locator(':scope > summary').click();
            const addProfile = accounts.locator('details > summary').first();
            await addProfile.click();
            const form = accounts.locator('.git-profile-form').first();
            const save = form.locator('.git-profile-actions .button.primary[type=submit]');
            await save.scrollIntoViewIfNeeded();
            assert.equal(await save.locator('svg').count(),1);
            const formBounds = await form.boundingBox(), saveBounds = await save.boundingBox();
            assert.ok(formBounds && saveBounds && saveBounds.height>=32 && Math.abs(saveBounds.width-formBounds.width)<=1);
            if (width === 1440) {
                const server = await execution.boundingBox(), git = await repository.boundingBox();
                assert.ok(server && git && server.height < git.height, 'The account form expands only the Git panel');
            }
            await layout(page,`git-profile-${language}-${width}`);
            await addProfile.click();
            assert.equal(application!.store.require<Project>('project',sshProject.id).workspace,'team/Eliza/nested-checkout');
            assert.deepEqual(sshContextRequests,[]);
            assert.equal(application!.bootstrap(user).executionContexts?.find(item=>item.projectId===sshProject.id)?.inspection,undefined);assert.equal(modelCalls,0);
            return {language,width,server:serverName,configuredDirectory:'/projects/team/Eliza/nested-checkout',sshChecked:false,
                gitCheckoutAvailable:false,noGitTransferActions:true,personalGitProfilesAvailable:true,
                configurationStillAvailable:true,keyboardOpenAndEscape:true,projectSaved:false,modelCalls};
        });
    }finally{
        page.off('request',watchWorkspaceRequests);
        await page.keyboard.press('Escape');
        if(originalViewport)await page.setViewportSize(originalViewport);
        await page.goto(originalUrl,{waitUntil:'domcontentloaded'});
        await page.locator('#wb-menubar .wb-brand').waitFor({state:'visible'});
        await switchLanguage(page,originalLanguage);
        await page.waitForFunction((projectId:string)=>document.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId===projectId,project.id);
        await page.locator('#message-input').waitFor({state:'visible'});
    }
    await check('deterministic-greeting-zero-model-calls', async () => {
        await page.locator('#mode-select').waitFor({state:'hidden'});
        await page.locator('#message-input').fill('come stai?');
        assert.ok(await page.locator('#composer').evaluate((form:HTMLElement)=>!form.nextElementSibling));
        const responsePromise = page.waitForResponse((response: any) => response.url().endsWith(`/api/conversations/${conversation.id}/messages`) && response.request().method() === 'POST');
        await page.locator('#send').click();
        const response = await responsePromise, run = await response.json();
        assert.equal(response.status(), 202); assert.equal(run.intent, 'service'); assert.equal(run.status, 'succeeded'); assert.equal(run.budget.callsUsed, 0);
        await page.waitForFunction(() => document.querySelector('#messages')?.textContent?.includes('come stai?'));
        const reply = page.locator('#messages .message.assistant.service').last();
        await reply.waitFor();
        assert.equal(await reply.locator('.message-activity').count(), 0);
        assert.ok(await page.locator('#wb-toggle-team').isHidden());
        await page.locator('#activity-strip').waitFor({state:'hidden'});
        assert.equal(await page.locator('#activity-strip > *').count(),0);
        assert.equal(modelCalls, 0);
        assert.ok(await page.locator('#composer').evaluate((form:HTMLElement)=>!form.nextElementSibling));
        return { intent: run.intent, status: run.status, modelCalls, completionInTranscript:true, historicalBanner:false, composerCaptionRemoved:true };
    });
    await check('context-compaction-action-fills-its-row', async () => {
        const viewport = page.viewportSize()!;
        const sizes = [320, 1440];
        try {
            for (const width of sizes) {
                await page.setViewportSize({width,height:700});
                await page.locator('#composer-context').click();
                const contextDialog = page.getByRole('dialog',{name:'Contesto della chat',exact:true});
                assert.match(await contextDialog.locator('.chat-context-summary').innerText(), /Prossima richiesta/i);
                assert.match(await contextDialog.locator('.context-compaction').innerText(), /Compattazione automatica.*85%/i);
                assert.ok(await contextDialog.evaluate((el:HTMLElement)=>el.scrollWidth <= el.clientWidth + 1));
                await layout(page, 'chat-context-' + width);
                const action = contextDialog.getByRole('button',{name:'Compatta contesto',exact:true});
                const checkpoint = contextDialog.getByRole('button',{name:'Stato del lavoro',exact:true});
                const geometry = await action.evaluate((button:HTMLElement) => {
                    const footer = button.closest('footer')!;
                    const description = button.previousElementSibling!.getBoundingClientRect();
                    const primary = button.getBoundingClientRect();
                    const secondary = footer.querySelector('button.subtle')!.getBoundingClientRect();
                    return {start:primary.left - secondary.left, end:secondary.right - primary.right,
                        heightDifference:primary.height - secondary.height, height:primary.height,
                        descriptionGap:primary.top - description.bottom, actionGap:secondary.top - primary.bottom};
                });
                assert.ok(Math.abs(geometry.start) <= 1 && Math.abs(geometry.end) <= 1 && Math.abs(geometry.heightDifference) <= 1 &&
                    geometry.height >= 34 && geometry.descriptionGap >= 7 && geometry.actionGap >= 7, JSON.stringify(geometry));
                await checkpoint.press('Enter');
                const checkpointDialog = page.getByRole('dialog',{name:'Stato del lavoro',exact:true});
                await checkpointDialog.waitFor({state:'visible'});
                await page.keyboard.press('Escape');
                await checkpointDialog.waitFor({state:'detached'});
                assert.ok(await contextDialog.isVisible());
                await page.keyboard.press('Escape');
                await action.waitFor({state:'detached'});
                await page.locator('#composer-context:focus').waitFor({state:'visible'});
            }
            return {sizes, fullWidth:true, equalActionHeights:true, checkpointRemainsAvailable:true};
        } finally { await page.setViewportSize(viewport); }
    });
    await check('automatic-approvals-require-confirmation-and-persist-only-in-this-chat', async () => {
        const ui = await context.newPage(); observe(ui,'chat-approvals');
        const {store} = application!;
        const chats = ['qa-confirmed', 'qa-manual'].map(id => store.put<Conversation>('conversation', {
            id,projectId:project.id,ownerId:user.id,title:'Prova approvazioni',messages:[],createdAt:now(),updatedAt:now()
        }));
        const select = ui.locator('#approval-mode');
        const dialog = ui.locator('.automatic-approval-dialog[open]');
        const open = async (id:string) => {
            // Navigate as a new document so a hash change cannot race a position save.
            await ui.goto('about:blank');
            await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${id}`);
            await select.waitFor();
            await settled(ui);
        };
        try {
            await ui.setViewportSize({width:1366,height:850});
            await open(chats[0]!.id);
            assert.equal(await select.inputValue(),'manual');
            await select.selectOption('automatic');
            await dialog.waitFor();
            assert.equal(await select.inputValue(),'manual');
            await layout(ui,'chat-approvals-1366');
            await ui.keyboard.press('Escape');
            await dialog.waitFor({state:'detached'});
            assert.equal(await select.inputValue(),'manual');
            await ui.setViewportSize({width:360,height:800});
            await select.selectOption('automatic');
            await layout(ui,'chat-approvals-360');
            const buttons = await dialog.locator('.dialog-actions button').evaluateAll((items:HTMLElement[]) =>
                items.map(item => item.getBoundingClientRect().toJSON()));
            assert.equal(buttons.length,2);
            assert.equal(buttons[0].y,buttons[1].y);
            assert.ok(Math.abs(buttons[0].width-buttons[1].width)<1);
            await dialog.getByRole('button',{name:'Attiva',exact:true}).click();
            assert.equal(await select.inputValue(),'automatic');
            await open(chats[1]!.id);
            assert.equal(await select.inputValue(),'manual');
            await open(chats[0]!.id);
            assert.equal(await select.inputValue(),'automatic');
            await select.selectOption('manual');
            await ui.reload();
            await select.waitFor();
            await settled(ui);
            assert.equal(await select.inputValue(),'manual');
            return {widths:[1366,360],escapeCancels:true,inlineActions:true,otherChatManual:true,automaticAfterReload:true,manualAfterReload:true};
        } finally {
            await ui.close();
            for (const chat of chats) store.remove('conversation',chat.id);
        }
    });
    await check('local-qwen4-gpu-reasoning-in-picker-and-saved-draft', async () => {
        const ui = await context.newPage(); observe(ui,'local-reasoning');
        const {store,catalog} = application!;
        const provider = store.put<Provider>('provider',{id:'cuda-qwen4',label:'Qwen4 GPU',kind:'openai-compatible',
            tag:'local',inferenceDevice:'gpu',baseUrl:'http://127.0.0.1:1/v1',nodeIds:[],resourceGroupIds:[],
            enabled:true,ownerId:user.id,createdAt:now()});
        const account = store.put<Account>('account',{id:'qa-qwen4-account',providerId:provider.id,ownerId:user.id,
            label:'GPU',shared:true,status:'ready',hasSecret:false});
        // Let the coordinator supply the level contract from the exact GPU model identity.
        const gpu = store.put<ModelRoute>('model',{id:'qa-qwen4-gpu',model:'qwen4-35b-a3b-uncensored-gpu',
            providerId:provider.id,accountId:account.id,label:'Qwen4 35B GPU',enabled:true,nodeIds:[],
            resourceGroupIds:[],capabilities:['chat','tools'],discoveryStatus:'present'});
        const chat = store.put<Conversation>('conversation',{id:'qa-qwen4-chat',projectId:project.id,ownerId:user.id,
            title:'Prova ragionamento locale',messages:[],createdAt:now(),updatedAt:now()});
        try {
            const levels = ['none','low','high','xhigh'];
            const model = catalog.models(user).find(item=>item.id===gpu.id);
            assert.equal(model?.reasoningEffortFormat,'template');
            assert.deepEqual(model.supportedReasoningEfforts,levels);
            await ui.setViewportSize({width:1366,height:850});
            await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${chat.id}`);
            await ui.locator('#model-picker').click();
            const picker = ui.locator('.model-choice-dialog[open]');
            await picker.locator('input[type=search]').fill('Qwen4');
            const choice = picker.locator(`[data-route-id="${gpu.id}"]`);
            await choice.waitFor();
            assert.ok(await choice.isEnabled());
            assert.match(await choice.innerText(),/Ragionamento regolabile/);
            await choice.click();
            const select = ui.locator('#reasoning-effort');
            await select.waitFor();
            assert.deepEqual(await select.evaluate((element: HTMLSelectElement) => [...element.options].map(option=>option.value)),levels);
            assert.equal(await select.inputValue(),'low');
            const saved = ui.waitForResponse((response:any)=>response.url().endsWith('/drafts/'+chat.id) &&
                response.request().method()==='PUT' && response.request().postDataJSON().reasoningEffort==='xhigh');
            await select.selectOption('xhigh');
            assert.ok((await saved).ok());
            await layout(ui,'local-reasoning-1366');
            await ui.setViewportSize({width:360,height:850});
            await ui.reload();
            await ui.waitForFunction(()=>document.querySelector<HTMLSelectElement>('#reasoning-effort')?.value==='xhigh');
            assert.ok(await select.isVisible());
            await layout(ui,'local-reasoning-360');
            return {model:gpu.model,levels,persistedAfterReload:true,widths:[1366,360]};
        } finally {
            await ui.close();
            for (const draft of store.all<{id:string;conversationId:string}>('ui-draft'))
                if (draft.conversationId===chat.id) store.remove('ui-draft',draft.id);
            store.remove('conversation',chat.id);
            store.remove('model',gpu.id);
            store.remove('account',account.id);
            store.remove('provider',provider.id);
        }
    });
    await check('in-chat-tool-results-and-file-diffs-before-mission-reply', async () => {
        const runId = 'qa-inline-work', taskId = 'qa-inline-task', writeId = 'qa-inline-write', readId = 'qa-inline-read';
        const chat = application!.store.put<Conversation>('conversation', {
            id:'qa-inline-chat', ownerId:user.id, projectId:project.id, title:'Prova degli strumenti in chat',
            createdAt:now(), updatedAt:now(), messages:[{id:'qa-inline-request',role:'user',text:'Aggiorna il file di prova.',runId,createdAt:now()}],
        });
        const run: Run = {...application!.store.require<Run>('run','qa-run-000'),
            id:runId, conversationId:chat.id, sourceMessageId:'qa-inline-request', mode:'mission', intent:'work', status:'executing', phase:'Verifica',
            createdAt:now(), updatedAt:now(),
            webQuery:'versione pubblica', webResearch:{provider:'Codex',query:'versione pubblica',observedAt:now(),
                sources:[],summary:'Sintesi della ricerca pubblica di prova.'},
            tasks:[{id:taskId,runId,label:'Sviluppo',role:'coder',routeId:route.id,status:'running',instruction:'Modifica il file',dependencies:[],attempt:1,
                evidenceIds:[writeId,readId],reasoningSummary:{source:'codex',text:'Sintesi pubblica di prova.',truncated:false},
                actions:[{title:'read_file',status:'succeeded',evidenceId:readId},
                    {title:'pwd',status:'completed',terminal:{command:'pwd',cwd:'/workspace',output:'/workspace',outputTruncated:false,exitCode:0}}]}],
            operations:[{id:'qa-inline-op',taskId,kind:'write',state:'succeeded',label:'write_file',digest:'test',
                startedAt:now(),evidenceId:writeId,fileChanges:[{path:'src/esempio.ts',kind:'modified'}]}],
        };
        application!.store.put('run',run);
        const common = {ownerId:user.id, projectId:project.id,runId,taskId,kind:'tool',createdAt:now(),ok:true};
        const patch = {execution:[{patch:{path:'src/esempio.ts',text:'--- a/src/esempio.ts\n+++ b/src/esempio.ts\n@@ -1 +1 @@\n-prima\n+dopo\n',truncated:false}}]};
        application!.store.put('evidence',{...common,id:writeId,title:'write_file',output:'Modificato',details:patch});
        application!.store.put('evidence',{...common,id:readId,title:'read_file',output:'Contenuto di prova.'});
        const replyId = 'qa-inline-reply';
        const directRunId = 'qa-inline-direct-run', directTaskId = 'qa-inline-direct-task';
        const directReadId = 'qa-inline-direct-read', directWriteId = 'qa-inline-direct-write';
        const directRun: Run = {...run,id:directRunId,projectId:sshProject.id,conversationId:'qa-inline-direct-chat',
            mode:'chat',status:'failed',errorCode:'TERMINAL_FAILED',error:'Il comando è terminato con un errore.',
            tasks:[{...run.tasks[0]!,id:directTaskId,runId:directRunId,status:'failed',evidenceIds:[directReadId,directWriteId],
                actions:[{title:'read_file',status:'succeeded',evidenceId:directReadId},
                    {title:'verifica',status:'failed',terminal:{command:'verifica',cwd:'/workspace',output:'Verifica non riuscita',outputTruncated:false,exitCode:1}}]}],
            operations:[{...run.operations![0]!,id:'qa-inline-direct-op',taskId:directTaskId,evidenceId:directWriteId,
                fileChanges:[...run.operations![0]!.fileChanges!,...Array.from({length:18},(_,index) =>
                    ({path:`src/modulo-${index+2}.ts`,kind:'created' as const}))]}]};
        const directChat = application!.store.put<Conversation>('conversation', {...chat,id:directRun.conversationId,projectId:sshProject.id,
            messages:[{...chat.messages[0]!,runId:directRun.id,authorLabel:user.name},
                {id:replyId,role:'assistant',routeId:route.id,source:'model',runId:directRun.id,status:'error',
                    text:'Ho modificato il file. La verifica del comando è fallita.',createdAt:now()}]});
        application!.store.put('run',directRun);
        const directEvidence = {...common,projectId:sshProject.id,runId:directRunId,taskId:directTaskId};
        application!.store.put('evidence',{...directEvidence,id:directReadId,title:'read_file',output:'Lettura della chat diretta.'});
        application!.store.put('evidence',{...directEvidence,id:directWriteId,title:'write_file',output:'Modificato nella chat diretta.',details:patch});
        const thread = await context.newPage(); observe(thread,'chat-work');
        const reads:string[] = [];
        thread.on('request',(request:any) => {
            const pathname = new URL(request.url()).pathname;
            for (const id of [readId,directReadId]) if (pathname === '/api/evidence/'+id) reads.push(id);
        });
        const openRead = async (panel:any, id:string, text:string) => {
            const actions = await closedActions(panel,2);
            await settled(thread);
            assert.ok(!reads.includes(id),'Opening Steps alone must not fetch the read receipt');
            const header = actions.first().locator('summary.trace-tool-header');
            await header.press('Enter');
            await actions.first().locator('.trace-output').filter({hasText:text}).waitFor();
            assert.equal(reads.filter(read => read===id).length,1);
            assert.equal(await actions.last().locator('.trace-tool-body').count(),0);
            await header.press('Enter');
            assert.equal(await panel.locator('.trace-output:visible').count(),0);
            await actions.last().locator('summary.trace-tool-header').press('Enter');
        };
        try {
            for (const width of [320,1366]) {
                reads.length = 0;
                application!.store.put('conversation',chat);
                application!.store.put('run',run);
                await thread.setViewportSize({width,height:800});
                await thread.goto(`${origin}/control#view=control&project=${project.id}&conversation=${chat.id}`);
                const work = thread.locator('[data-activity-run-id="qa-inline-work"]');
                await work.locator('.turn-files > summary').click();
                const file = work.locator('.turn-file-diff');
                await file.getByText('src/esempio.ts',{exact:true}).waitFor();
                assert.equal(await work.locator('.turn-file-kind').innerText(),'Modificato');
                await file.locator('summary').click();
                await file.locator('.trace-line.add code').waitFor();
                assert.equal(await file.locator('.trace-line.remove code').innerText(),'-prima');
                const tools = work.locator('.model-progress.message-tool-activity[data-trace-key="summary-qa-inline-task"][open][data-live-progress]');
                await tools.getByText('Sintesi pubblica di prova.').waitFor();
                await openRead(tools,readId,'Contenuto di prova.');
                assert.equal(await tools.locator('.trace-command .trace-shell').innerText(),'pwd');
                assert.equal(await tools.locator('.trace-command .trace-output').innerText(),'/workspace');
                assert.equal(await work.locator('[data-trace-key="execution"], .trace-tool-receipt').count(),0);
                const search = work.locator('.message-web-sources');
                await search.locator('summary').click();
                assert.equal(await search.locator('.web-source-provider').innerText(),'Codex');
                await search.getByText('Sintesi della ricerca pubblica di prova.').waitFor();
                assert.equal(await search.locator('a').count(),0);
                assert.equal(await thread.locator('[data-activity-run-id]').count(),1);
                assert.ok(await work.evaluate((element:HTMLElement)=>element.scrollWidth<=element.clientWidth+1));
                application!.store.put<Run>('run',{...run,status:'succeeded',updatedAt:now(),
                    tasks:[{...run.tasks[0]!,status:'succeeded'}]});
                application!.store.put<Conversation>('conversation',{...chat,updatedAt:now(),messages:[...chat.messages,
                    {id:'qa-mission-answer',runId,role:'assistant',status:'complete',text:'Modifica verificata.',createdAt:now()}]});
                application!.store.emit({ownerId:user.id,projectId:project.id,runId,type:'state.changed'});
                await thread.locator('[data-message-id="qa-mission-answer"]').getByText('Modifica verificata.').waitFor();
                assert.equal(await work.locator('details[open]').count(),0);
                assert.ok(await work.evaluate((node:HTMLElement) => {
                    const transcript = node.closest('#messages')!;
                    const request = transcript.querySelector('[data-message-id="qa-inline-request"]')!;
                    const reply = transcript.querySelector('[data-message-id="qa-mission-answer"]')!;
                    return request.getBoundingClientRect().bottom <= node.getBoundingClientRect().top + 1 &&
                        node.getBoundingClientRect().bottom <= reply.getBoundingClientRect().top + 1;
                }),'Mission activity belongs between the request and its final reply');

                await thread.goto(`${origin}/control#view=control&project=${sshProject.id}&conversation=${directChat.id}`);
                const request = thread.locator('[data-message-id="qa-inline-request"]');
                const reply = thread.locator(`[data-message-id="${replyId}"]`);
                const body = reply.locator(':scope > .message-content.message-section');
                const activity = reply.locator('.message-activity-panel.message-evidence');
                await body.getByText('Ho modificato il file. La verifica del comando è fallita.').waitFor();
                assert.equal(await request.locator('.message-author').innerText(),user.name);
                assert.equal(await request.locator('.message-content.message-section').innerText(),'Aggiorna il file di prova.');
                assert.equal(await activity.locator('.message-operation-summary').getAttribute('data-state'),'warning');
                assert.equal(await activity.locator('.chat-failure').count(),1);
                assert.equal(await reply.locator('.operation-summary-details').count(),0);
                const boxes = await reply.evaluate((element: HTMLElement) => {
                    const box = (selector: string) => element.querySelector(selector)?.closest('.message-section');
                    const content = box('.message-body'), activity = box('.message-operation-summary');
                    const files = box('.turn-files'), sources = box('.message-web-sources');
                    return {
                        activityAboveBody: !!content && !!activity && activity.parentElement?.lastElementChild === activity &&
                            activity.getBoundingClientRect().bottom <= content.getBoundingClientRect().top+1 && !!files &&
                            files.getBoundingClientRect().bottom < activity.getBoundingClientRect().top,
                        differentSections: new Set([content,activity,files,sources]).size === 4 && !!files && !!sources,
                        noOverflow: element.scrollWidth <= element.clientWidth + 1,
                    };
                });
                assert.deepEqual(boxes,{activityAboveBody:true,differentSections:true,noOverflow:true});
                const files = reply.locator('.turn-files');
                await files.locator(':scope > summary').press('Enter');
                const changes = files.locator(':scope > .turn-file-diff');
                assert.equal(await changes.count(),19);
                assert.equal(await files.locator('.turn-files-more').count(),0);
                assert.equal(await changes.last().locator('.turn-file-path').innerText(),'src/modulo-19.ts');
                const directFile = changes.first();
                await directFile.locator('summary').press('Enter');
                const line = directFile.locator('.trace-line.add button');
                await line.waitFor();
                const ask = directFile.locator('.trace-diff-quote button');
                assert.ok(await ask.isHidden());
                await line.press('Enter');
                assert.ok(await ask.isVisible());
                assert.ok(await ask.isEnabled());
                const disclosure = activity.locator('.model-progress.message-tool-activity');
                assert.equal(await disclosure.getAttribute('open'),null);
                await disclosure.locator(':scope > summary').press('Enter');
                await disclosure.getByText('Sintesi pubblica di prova.').waitFor();
                await openRead(disclosure,directReadId,'Lettura della chat diretta.');
                const failed = disclosure.locator('.trace-command');
                assert.equal(await failed.locator('.trace-shell').innerText(),'verifica');
                assert.equal(await failed.locator('.trace-output').innerText(),'Verifica non riuscita');
                assert.match(await failed.locator('.trace-command-meta').innerText(),/exit 1/);
                assert.equal(await activity.locator('[data-trace-key="execution"], .trace-tool-receipt').count(),0);
                await thread.goto('about:blank');
            }
            return { widths:[320,1366], beforeFirstReply:true, readEvidence:true, terminal:true, publicSummary:true, providerSearchSummary:true, inlineDiff:true, directChatSections:true, askVisibleOnlyAfterSelection:true,
                lazyEvidence:true,directlyAccessibleFiles:19,missionActivityBeforeAnswer:true,activityBeforeAnswer:true };
        } finally {
            await thread.close();
            for (const id of [writeId,readId,directWriteId,directReadId]) application!.store.remove('evidence',id);
            application!.store.remove('run',directRun.id);
            application!.store.remove('conversation',directChat.id);
            application!.store.remove('run',runId);
            application!.store.remove('conversation',chat.id);
        }
    });
    await check('formatted-web-results-in-chat', async () => {
        const ui = await context.newPage(); observe(ui,'web-results');
        const query = 'Configurazione della rete di prova';
        const url = 'https://docs.example.org/network';
        const summary = [
            '## Rete di prova', '', 'Il servizio è **disponibile**.', '',
            '| Parametro | Valore |', '|---|---|', '| ID | `4663` |',
            '| Endpoint | `https://gateway.example.org/long-path-for-mobile/endpoint` |',
            '| Guida | [Documentazione]('+url+') |', '',
            '- Consulta i parametri della rete.',
            '- Controlla lo stato del [servizio interno](http://127.0.0.1/admin).',
        ].join('\n');
        const chat = application!.store.put<Conversation>('conversation',{
            id:'qa-web-chat',projectId:project.id,ownerId:user.id,title:query,createdAt:now(),updatedAt:now(),
            messages:[{id:'qa-web-request',role:'user',text:query,createdAt:now()},
                {id:'qa-web-reply',role:'assistant',routeId:route.id,status:'complete',source:'model',
                    text:'Ho consultato la documentazione della rete.',createdAt:now(),
                    webResearch:{provider:'Codex',query,observedAt:now(),summary,sources:[
                        {title:'Parametri della rete',url,retrieval:'page',excerpt:'La rete usa il **protocollo HTTPS**. [Intranet](http://provider.local/private)'},
                    ]}}],
        });
        const widths = [1366,360];
        try {
            for (const width of widths) {
                await ui.setViewportSize({width,height:1100});
                await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${chat.id}`);
                const panel = ui.locator('[data-message-id="qa-web-reply"] .message-web-sources');
                const toggle = panel.locator(':scope > summary');
                await toggle.waitFor();
                assert.equal(await panel.getAttribute('open'),null);
                await toggle.press('Enter');
                const report = panel.locator('.web-provider-summary');
                await report.getByRole('heading',{name:'Rete di prova'}).waitFor();
                assert.equal(await report.locator('strong').filter({hasText:'disponibile'}).count(),1);
                assert.deepEqual(await report.locator('th').allTextContents(),['Parametro','Valore']);
                assert.equal(await report.locator('tbody tr').count(),3);
                assert.equal(await report.locator('td code').first().innerText(),'4663');
                assert.equal(await report.locator('ul > li').count(),2);
                assert.equal(await report.getByRole('link',{name:'Documentazione'}).getAttribute('href'),url);
                assert.equal(await panel.locator('.web-source-excerpt strong').innerText(),'protocollo HTTPS');
                assert.equal(await panel.locator('a:not([href="'+url+'"])').count(),0);
                await report.locator('table').evaluate((node:HTMLElement)=>node.scrollIntoView({block:'center'}));
                await layout(ui,'chat-web-results-'+width);
                for (const block of [panel,report,panel.locator('.web-source-excerpt')])
                    assert.ok(await block.evaluate((node:HTMLElement)=>node.scrollWidth<=node.clientWidth+1));
                await toggle.press('Enter');
                assert.ok(await report.isHidden());
                await ui.goto('about:blank');
            }
            return {widths,formattedSummary:true,formattedExcerpt:true,privateLinksInert:true};
        } finally {
            await ui.close();
            application!.store.remove('conversation',chat.id);
        }
    });
    await check('live-model-progress-and-readable-markdown', async () => {
        const runId = 'progress-run', taskId = 'progress-task', conversationId = 'progress-chat';
        const chat: Conversation = {id:conversationId, projectId:project.id, ownerId:user.id,
            title:'Verifica della distribuzione', createdAt:now(), updatedAt:now(),
            messages:[{id:'progress-request',role:'user',text:'Verifica la distribuzione.',createdAt:now(),runId},
                {id:'progress-answer',role:'assistant',routeId:route.id,text:'',source:'model',createdAt:now(),runId,status:'streaming'}]};
        const answer = chat.messages[1]!;
        const run: Run = {...application!.store.require<Run>('run','qa-run-000'), id:runId, conversationId,
            sourceMessageId:'progress-request',mode:'chat',status:'executing',phase:'Risposta diretta dell’orchestratore',operations:[],
            createdAt:now(),updatedAt:now(),tasks:[{id:taskId,runId,label:'Chat',role:'primary',status:'running',startedAt:now(),
                routeId:route.id,reasoningStartedAt:now(),instruction:'Verifica',dependencies:[],attempt:1,evidenceIds:[]}]};
        const task = run.tasks[0]!;
        const publish = () => {
            run.updatedAt = chat.updatedAt = now();
            application!.store.put('conversation',chat);
            application!.store.put('run',run);
            application!.store.emit({ownerId:user.id,projectId:project.id,runId,taskId,type:'task.summary_updated'});
        };
        const ui = await context.newPage(); observe(ui,'live-progress');
        try {
            for (const width of [1366,360]) {
                await ui.setViewportSize({width,height:800});
                answer.text = ''; answer.status = 'streaming'; run.status = 'executing'; task.status = 'running';
                delete task.reasoningSummary; delete task.thinkingMs; delete task.actions;
                publish();
                await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${conversationId}`);
                const reply = ui.locator('[data-message-id="progress-answer"]');
                const panel = reply.locator('.message-activity-panel .model-progress');
                await panel.getByText('Ragionamento in corso').waitFor();
                assert.equal(await panel.locator('.trace-summary,summary').count(),0);
                task.actions = [{title:'read_file',kind:'tool',status:'succeeded',invocation:'read_file(path="src/app.ts")'}];
                publish();
                await panel.locator('.progress-record .trace-tool-preview').filter({hasText:'src/app.ts'}).waitFor();
                await closedActions(panel,1);
                assert.equal(await panel.locator('.progress-step').count(),1);
                assert.match(await panel.locator('.progress-explanation').innerText(),/app\.ts/);
                const duplicateIndex = reply.locator('.trace-reasoning,.reasoning-note');
                assert.equal(await duplicateIndex.count(),0);
                const paragraphs = ['Verifico dove viene avviata l’applicazione.',
                    'La guida indica due possibili punti di ingresso. Confronto i moduli importati e i percorsi dichiarati nella configurazione per identificare la versione che viene caricata quando si apre la schermata iniziale.'];
                const note = paragraphs.join('\n');
                assert.ok(note.length > 240);
                task.actions[0]!.publicUpdate = note;
                publish();
                const annotated = panel.locator('ol.trace-summary > li.progress-item > .progress-update');
                await annotated.waitFor();
                assert.deepEqual(await annotated.locator('p').allTextContents(),paragraphs);
                assert.equal(await duplicateIndex.count(),0);
                for (const paragraph of paragraphs) assert.equal((await reply.textContent() ?? '').split(paragraph).length,2);
                assert.ok(await annotated.evaluate((el:HTMLElement)=>el.scrollWidth<=el.clientWidth+1));
                assert.equal(await panel.locator('.progress-step').count(),1);
                assert.equal(await panel.locator('.progress-update + .progress-record .trace-tool-preview').innerText(),'read_file(path="src/app.ts")');
                delete task.actions;
                task.reasoningSummary = {source:'openai-responses',text:'Controllo il file **`src/app.ts`**.',truncated:false};
                publish();
                await panel.locator('.trace-summary strong code').waitFor();
                assert.equal(await reply.locator('.message-content').count(),0);
                await layout(ui,'chat-progress-'+width);
                assert.equal(await duplicateIndex.count(),0);
                assert.equal((await reply.textContent() ?? '').split('Controllo il file src/app.ts.').length,2);
                await panel.locator(':scope > summary').press('Enter');
                task.reasoningSummary.text += '\n\nConfronto i risultati dei test.';
                publish();
                await panel.locator('ol.trace-summary').getByText('Confronto i risultati dei test.').waitFor({state:'attached'});
                assert.equal(await panel.getAttribute('open'),null);
                await panel.locator(':scope > summary').press('Enter');
                await panel.locator('ol.trace-summary').getByText('Confronto i risultati dei test.').waitFor();
                assert.equal(await duplicateIndex.count(),0);
                assert.equal(await reply.getByText('Confronto i risultati dei test.',{exact:true}).count(),1);
                assert.equal(await panel.locator('.progress-item[data-step="2"] .progress-public').innerText(),'Confronto i risultati dei test.');
                answer.text = '## Verifica\n\n**File `src/app.ts`**\n\n---\n\n4. **Distribuzione**\n   - `npm test`';
                answer.status = 'complete'; task.status = run.status = 'succeeded'; task.thinkingMs = 1250;
                publish();
                const body = reply.locator('.message-content');
                await body.locator('ol[start="4"] > li > ul li code').waitFor();
                assert.equal(await body.locator('strong code').innerText(),'src/app.ts');
                assert.equal(await body.locator('hr').count(),1);
                assert.doesNotMatch(await body.innerText(),/---|\*\*|`/);
                assert.equal(await panel.getAttribute('open'),null);
                assert.equal(await panel.getAttribute('data-live-progress'),null);
                assert.equal(await duplicateIndex.count(),0);
                await panel.locator(':scope > summary').press('Enter');
                await panel.locator('ol.trace-summary').getByText('Confronto i risultati dei test.').waitFor();
                assert.equal(await panel.getByRole('listitem').count(),2);
                assert.doesNotMatch(await panel.innerText(),/token|Durata|1,25|Verifica|Inizio/);
                assert.match(await reply.locator('.measure-details').textContent() ?? '',/1,25 s/);
                assert.ok(await reply.evaluate((el:HTMLElement)=>el.scrollWidth <= el.clientWidth + 1));
                await layout(ui,'chat-progress-result-'+width);
                await ui.goto('about:blank');
            }
            return {widths:[1366,360],publicSummary:true,singleTimeline:true,duplicateIndexAbsent:true,publicSteps:2,stepsWithoutSummary:true,publicActionUpdate:true,measurementsSeparate:true,activityOnly:true,manualCollapse:true,finalCollapse:true,nestedMarkdown:true};
        } finally {
            await ui.close();
            application!.store.remove('run',runId);
            application!.store.remove('conversation',conversationId);
        }
    });
    await check('ordered-tool-output-and-chat-image-download', async () => {
        const ui = await context.newPage(); observe(ui,'chat-output');
        const chatId = 'qa-output-chat';
        let artifactId: string | undefined;
        try {
            // Only the local Node version probe runs. No model or remote workspace is involved.
            const probe = spawnSync(process.execPath, ['--version'], {cwd:directory, encoding:'utf8'});
            assert.equal(probe.status,0);
            assert.equal(probe.stdout.trim(),process.version);
            const terminal = {command:'node --version',output:probe.stdout,exitCode:probe.status,outputTruncated:false};
            const paragraphs = ['Cerco il file di avvio.', 'Parto dalla cartella dei sorgenti.'];
            const first = paragraphs.join('\n\n'), second = 'Controllo la versione di Node.js.';
            const text = first + '\n\n' + second;
            const files = ['src/app.ts','src/config.ts',...Array.from({length:36},(_,i)=>'src/modulo-'+i+'.ts')];
            const list = {title:'list_files',invocation:'list_files(directory="src")',output:files.join('\n'),observation:{entries:files.length,partial:true}};
            const find = {title:'find_files',invocation:'find_files(query="app", directory="src")',output:'src/app.ts'};
            const png = await ui.evaluate((version:string) => {
                const canvas = document.createElement('canvas');
                canvas.width = 640; canvas.height = 480;
                const g = canvas.getContext('2d')!;
                g.fillStyle = '#15364b'; g.fillRect(0,0,640,480);
                g.fillStyle = '#58dfc4'; g.font = 'bold 28px sans-serif';
                g.fillText('File di avvio',48,100); g.fillText('Node.js',48,300);
                g.fillStyle = '#ffffff'; g.font = '48px monospace';
                g.fillText('src/app.ts',48,174); g.fillText(version,48,374);
                return canvas.toDataURL('image/png');
            },process.version);
            const bytes = Buffer.from(png.split(',')[1],'base64');
            const file = application!.knowledge.addBinaryArtifact(user,project.id,'verifica.png',{mime:'image/png',bytes});
            artifactId = file.id;
            application!.store.put<Conversation>('conversation',{
                id:chatId,projectId:project.id,ownerId:user.id,title:'Avvio del progetto',createdAt:now(),updatedAt:now(),
                messages:[
                    {id:'qa-output-request',role:'user',text:'Trova il file di avvio e controlla la versione di Node.js.',createdAt:now()},
                    {id:'qa-output-answer',role:'assistant',routeId:route.id,status:'complete',source:'model',createdAt:now(),
                        text:'Il file di avvio è **`src/app.ts`**.\n\n![Riepilogo della verifica](./verifica.png)',
                        attachmentIds:[file.id],reasoningSummary:{source:'codex',text,truncated:false},
                        actions:[{...list,kind:'tool',status:'succeeded',progressOffset:first.length},
                            {...find,kind:'tool',status:'succeeded',progressOffset:first.length},
                            {title:terminal.command,kind:'command',status:'succeeded',terminal,progressOffset:text.length}]},
                ],
            });
            await context.grantPermissions(['clipboard-write','clipboard-read'],{origin});
            const reply = ui.locator('[data-message-id="qa-output-answer"]');
            const panel = reply.locator('.model-progress.message-tool-activity');
            const preview = reply.locator('.message-content .message-image-preview');
            const imageSize = async (image:any) => {
                await image.waitFor();
                assert.ok(await image.getAttribute('src') === png,'The rendered PNG must match the original');
                const size = await image.evaluate(async (node:HTMLImageElement) => {
                    await node.decode();
                    const box = node.getBoundingClientRect();
                    return {width:node.naturalWidth,height:node.naturalHeight,
                        scale:Math.min(box.width/node.naturalWidth,box.height/node.naturalHeight)};
                });
                assert.equal(size.width,640); assert.equal(size.height,480);
                assert.ok(size.scale > 0);
                return size.scale;
            };
            const widths = [1366,360];
            for (const width of widths) {
                await ui.setViewportSize({width,height:1000});
                await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${chatId}`);
                await preview.scrollIntoViewIfNeeded();
                const open = preview.locator('.message-image-open:enabled');
                await open.waitFor();
                assert.equal(await reply.locator('.message-image-preview').count(),1);
                const thumbnail = await imageSize(preview.getByRole('img',{name:'Riepilogo della verifica'}));
                await layout(ui,'chat-image-'+width);
                await open.press('Enter');
                const dialog = ui.getByRole('dialog',{name:file.name,exact:true});
                assert.ok(await imageSize(dialog.locator('img')) > thumbnail);
                await layout(ui,'chat-image-dialog-'+width);
                const [download] = await Promise.all([ui.waitForEvent('download'),dialog.locator('.message-image-download').click()]);
                assert.equal(download.suggestedFilename(),file.name);
                assert.deepEqual(await readFile(await download.path()),bytes);
                await ui.keyboard.press('Escape');
                await dialog.waitFor({state:'detached'});
                await preview.locator('.message-image-open:focus').waitFor();

                assert.equal(await panel.getAttribute('open'),null);
                assert.equal(await panel.locator('.trace-output:visible').count(),0);
                await panel.locator(':scope > summary').press('Enter');
                const actions = await closedActions(panel,3);
                const items = panel.locator('ol.trace-summary > li.progress-item');
                assert.equal(await items.count(),3);
                assert.equal(await items.locator(':scope > .progress-step + .progress-record > details.trace-tool').count(),3);
                assert.deepEqual(await items.first().locator('.progress-public p').allTextContents(),paragraphs);
                // Two actions share an offset. Only the one without a fresh public update needs an explanation.
                const fallback = items.locator(':scope > .progress-explanation');
                assert.equal(await fallback.count(),1);
                const explanation = await fallback.textContent();
                assert.ok(explanation?.trim() && !explanation.includes('find_files'));
                assert.deepEqual(await items.evaluateAll((rows:HTMLElement[]) => rows.map(row => [
                    row.querySelector('.progress-step')?.textContent, row.querySelector('.trace-tool-preview')?.textContent,
                ])), [[paragraphs.join(''),list.invocation],[explanation,find.invocation],[second,terminal.command]]);
                await panel.scrollIntoViewIfNeeded();
                await layout(ui,'chat-output-'+width);
                for (const [index,expected] of [list.output,find.output,terminal.output].entries()) {
                    const action = actions.nth(index);
                    const heading = action.locator('summary.trace-tool-header');
                    await heading.press('Enter');
                    await action.locator('.trace-output').waitFor();
                    assert.equal(await action.locator('.trace-output').textContent(),expected);
                    assert.equal(await action.locator('.trace-shell').textContent(),await heading.locator('.trace-tool-preview').textContent());
                    assert.equal(await panel.locator('details.trace-tool[open]').count(),1);
                    if (index===0) {
                        assert.equal(await items.locator('.progress-outcome:visible').count(),1);
                        const box = action.locator('.trace-tool-body .progress-outcome:visible');
                        assert.match(await box.innerText(),/38 voci · parziale/);
                        await box.scrollIntoViewIfNeeded();
                        await layout(ui,'chat-list-outcome-'+width);
                    }
                    if (index!==2) {
                        await heading.press('Enter');
                        assert.equal(await panel.locator('.trace-output:visible,.progress-outcome:visible').count(),0);
                    }
                }
                assert.match(await panel.locator('.trace-command-meta').innerText(),/exit 0/);
                assert.equal(await reply.locator('.trace-command').count(),1);
                assert.ok(await reply.evaluate((node:HTMLElement) => [node,...node.querySelectorAll<HTMLElement>(
                    '.trace-summary,.progress-item,.progress-outcome,.trace-tool,.trace-shell,.trace-output,.message-image-preview')].every(el=>el.scrollWidth<=el.clientWidth+1)));
                await panel.locator('.trace-command .trace-output').scrollIntoViewIfNeeded();
                await layout(ui,'chat-command-'+width);
                await ui.bringToFront();
                await ui.evaluate(() => navigator.clipboard.writeText(''));
                await panel.locator('.trace-command .trace-copy-output').click();
                await ui.waitForFunction(async (value:string) => await navigator.clipboard.readText() === value,terminal.output);
                await ui.goto('about:blank');
            }
            return {widths,publicSteps:2,sharedOffsetExplanations:1,orderedActions:[list.title,find.title,terminal.command],terminalExitCode:terminal.exitCode,
                uniformSteps:{groupedParagraphs:paragraphs.length,terminalExit:terminal.exitCode,entries:list.observation.entries,partialListOnlyInOpenAction:true},
                outputCopied:true,inlineImage:true,enlargedImage:true,originalDownload:true,actionsInitiallyClosed:true,keyboardToggle:true};
        } finally {
            await context.clearPermissions();
            await ui.close();
            application!.store.remove('conversation',chatId);
            if (artifactId) application!.knowledge.removeArtifact(user,artifactId);
        }
    });
    await check('live-action-disclosures-grow-and-collapse-on-completion', async () => {
        const ui = await context.newPage(); observe(ui,'action-disclosures');
        const runId = 'qa-disclosure-run', conversationId = 'qa-disclosure-chat', taskId = 'qa-disclosure-task';
        const evidenceId = 'qa-disclosure-receipt';
        const widths = [1366,360], count = 24, selected = 15;
        const updates = Array.from({length:count+1},(_,index)=>'Leggo il modulo '+index+' del progetto.');
        const progress = (size:number) => updates.slice(0,size).join('\n\n');
        try {
            for (const summarized of [true,false]) for (const width of widths) {
                const screenshot = summarized ? 'chat-disclosures' : 'chat-explanations';
                const action = (index:number, running=false) => ({
                    id:'read-'+index,kind:'tool' as const,title:'read_file',status:running?'running':'succeeded',
                    progressOffset:summarized ? progress(index+1).length : 0,
                    invocation:'read_file(path="src/modulo-'+index+'.ts")',output:running?undefined:'export const modulo = '+index+';',
                    outputTruncated:index===count,
                    observation:index===selected && !running ? {firstLine:1,lastLine:89,totalLines:89} : undefined,
                });
                const chat:Conversation = {id:conversationId,projectId:project.id,ownerId:user.id,
                    title:'Controllo dei moduli',createdAt:now(),updatedAt:now(),messages:[
                        {id:'qa-disclosure-request',role:'user',text:'Controlla i moduli del progetto.',createdAt:now(),runId},
                        {id:'qa-disclosure-answer',role:'assistant',routeId:route.id,text:'',source:'model',
                            createdAt:now(),runId,status:'streaming'}]};
                const actions = Array.from({length:count},(_,index)=>action(index,index===selected));
                const summary = summarized ? {source:'codex' as const,text:progress(count),truncated:false} : undefined;
                const run:Run = {...application!.store.require<Run>('run','qa-run-000'),id:runId,conversationId,
                    sourceMessageId:'qa-disclosure-request',status:'executing',phase:'Lettura file',createdAt:now(),updatedAt:now(),
                    tasks:[{id:taskId,runId,label:'Chat',role:'primary',status:'running',startedAt:now(),instruction:'Leggi',
                        routeId:route.id,actions,reasoningSummary:summary,dependencies:[],attempt:1,evidenceIds:[]}]};
                const publish = () => {
                    run.updatedAt = chat.updatedAt = now();
                    application!.store.put('conversation',chat);
                    application!.store.put('run',run);
                    application!.store.emit({ownerId:user.id,projectId:project.id,runId,taskId,type:'state.changed'});
                };
                publish();
                await ui.setViewportSize({width,height:900});
                await ui.goto(`${origin}/control#view=control&project=${project.id}&conversation=${conversationId}`);
                const reply = ui.locator('[data-message-id="qa-disclosure-answer"]');
                const panel = reply.locator('.model-progress.message-tool-activity');
                const language = summarized ? 'it' : 'en';
                await panel.first().waitFor();
                await switchLanguage(ui,language);
                assert.equal(await panel.count(),1);
                assert.notEqual(await panel.getAttribute('open'),null);
                assert.equal(await panel.locator('[data-executing]').getAttribute('data-step'),String(selected+1));
                await layout(ui,screenshot+'-active-'+width);
                await panel.locator(':scope > summary').press('Enter');
                assert.equal(await panel.getAttribute('open'),null);
                const marker = panel.locator(':scope > summary .model-progress-state[data-active-step][aria-label]');
                assert.equal(await reply.locator('.activity-jump,.model-progress-current').count(),0);
                assert.ok(await marker.isVisible());
                assert.equal(await marker.textContent(),'');
                await panel.locator(':scope > summary').press('Enter');
                const footer=panel.locator(':scope > ol.trace-summary + button.turn-collapse:last-child');
                assert.equal(await footer.count(),1);
                assert.ok(await footer.evaluate((button:HTMLElement)=>{
                    const phase=button.querySelector('.model-progress-label');
                    const collapse=button.querySelector('.collapse-label');
                    if(!phase?.textContent?.trim() || !collapse?.textContent?.trim()) return false;
                    const box=button.getBoundingClientRect(), left=phase.getBoundingClientRect(), right=collapse.getBoundingClientRect();
                    return button.scrollWidth<=button.clientWidth+1 && left.width>0 && right.width>0 &&
                        left.right<right.left && left.left-box.left<25 && box.right-right.right<25 &&
                        right.top<left.bottom && left.top<right.bottom;
                }));
                assert.equal(await panel.locator('.model-progress-state').count(),1);
                assert.ok(await marker.isHidden());
                assert.ok(await panel.locator('[data-executing] summary .pill').isVisible());
                const rows = await closedActions(panel,count);
                const partial = panel.locator('li.progress-item').nth(count);
                const hasMore = summarized ? width===1366 : width===360;
                const toggle = partial.locator('.trace-load');
                const checkPartial = async (open:boolean) => {
                    assert.doesNotMatch(await partial.textContent(),/Partial output|Output parziale/);
                    assert.equal(await partial.locator('.trace-output:visible').count(),open?1:0);
                    assert.equal(await partial.locator('.trace-load:visible').count(),open && hasMore?1:0);
                };
                const checkExplanations = async (size:number) => {
                    const items = panel.locator('ol.trace-summary > li.progress-item');
                    assert.equal(await items.count(),size);
                    assert.equal(await items.locator(':scope > .progress-step').count(),size);
                    assert.equal(await items.locator(':scope > .progress-explanation').count(),summarized ? 0 : size);
                    assert.equal(await items.locator(':scope > .progress-public').count(),summarized ? size : 0);
                    assert.equal(await items.locator('.progress-record > .progress-outcome').count(),0);
                    if (size===count) assert.equal(await items.locator('.progress-outcome').count(),0);
                    const texts: string[] = await items.locator(':scope > .progress-step + .progress-record').evaluateAll((records:HTMLElement[]) =>
                        records.sort((a,b)=>Number(a.parentElement!.dataset.step)-Number(b.parentElement!.dataset.step)).map(record => {
                            const step = record.previousElementSibling as HTMLElement;
                            return step.getBoundingClientRect().height && step.scrollWidth <= step.clientWidth + 1 ? step.innerText.trim() : '';
                        }));
                    assert.equal(texts.length,size);
                    if (summarized) assert.deepEqual(texts,updates.slice(0,size));
                    else for (const [index,text] of texts.entries()) {
                        assert.ok(text.includes('modulo-'+index+'.ts'), 'The explanation must name the file of the following action');
                        assert.ok(text.includes(' ') && text.length <= 180 && !text.includes('read_file(') && !text.includes('export const'),
                            'Each action needs a short sentence separate from its invocation and output');
                    }
                };
                const liveHeight = async (size:number) => {
                    await settled(ui);
                    await checkExplanations(size);
                    const height = await panel.locator('.trace-summary').evaluateAll((lists:HTMLElement[]) => {
                        const transcript = lists[0].closest('#messages')!;
                        return {list:lists.reduce((n,list)=>n+list.clientHeight,0),content:lists.reduce((n,list)=>n+list.scrollHeight,0),viewport:transcript.clientHeight};
                    });
                    assert.ok(height.list>height.viewport && height.content<=height.list+1,
                        'The live steps must grow beyond one viewport without an inner scrollbar: '+JSON.stringify(height));
                    return height.list;
                };
                const initialHeight = await liveHeight(count);
                const target = panel.locator('li[data-step="'+(selected+1)+'"] details.trace-tool');
                const header = target.locator('summary.trace-tool-header');
                const verifySelected = async () => {
                    await target.locator('.trace-output').waitFor();
                    assert.equal(await panel.locator('details.trace-tool[open]').count(),1);
                    assert.equal(await panel.locator('.trace-tool-body').count(),1);
                    assert.equal(await target.locator('.trace-shell').textContent(),actions[selected].invocation);
                    assert.equal(await target.locator('.trace-output').textContent(),actions[selected].output);
                    assert.equal(await panel.locator('.progress-outcome:visible').count(),1);
                    const box = target.locator('.trace-tool-body .progress-outcome:visible');
                    assert.ok((await box.innerText()).includes(language==='en' ? 'Lines 1–89 of 89' : 'Righe 1–89 di 89'));
                    assert.ok(await box.evaluate((node:HTMLElement)=>node.scrollWidth<=node.clientWidth+1));
                };
                await header.scrollIntoViewIfNeeded();
                await header.press('Enter');
                await target.locator('.trace-shell').waitFor();
                assert.equal(await target.locator('.trace-output').count(),0);
                const expandedHeight = await liveHeight(count);
                assert.ok(expandedHeight>initialHeight);
                actions[selected] = action(selected);
                const lastRead = action(count);
                const recorded = lastRead.output + (hasMore ? '\nexport const altro = true;' : '');
                application!.store.put('evidence',{id:evidenceId,ownerId:user.id,projectId:project.id,runId,taskId,
                    kind:'tool',createdAt:now(),ok:true,title:'read_file',output:recorded});
                run.tasks[0].evidenceIds.push(evidenceId);
                actions.push(Object.assign(lastRead,{evidenceId}));
                if (summary) summary.text = progress(count+1);
                publish();
                await rows.nth(count).waitFor();
                await verifySelected();
                await checkPartial(false);
                assert.ok(await liveHeight(count+1)>expandedHeight);
                assert.ok(await header.evaluate((node:HTMLElement)=>node.ownerDocument.activeElement===node));
                await layout(ui,screenshot+'-live-'+width);
                run.status = run.tasks[0].status = 'succeeded';
                Object.assign(chat.messages[1],{status:'complete',text:'Tutti i moduli sono leggibili.',actions,reasoningSummary:summary});
                publish();
                await reply.locator('.message-content').getByText('Tutti i moduli sono leggibili.').waitFor();
                assert.equal(await panel.getAttribute('data-live-progress'),null);
                assert.equal(await panel.getAttribute('open'),null);
                assert.equal(await panel.locator('details.trace-tool[open], .trace-tool-body').count(),0);
                assert.ok(await panel.locator('.trace-summary').isHidden());
                await layout(ui,screenshot+'-finished-'+width);
                assert.ok(await reply.evaluate((node:HTMLElement) => {
                    const viewport = node.closest('#messages')!.getBoundingClientRect();
                    const answer = node.querySelector('.message-content')!.getBoundingClientRect();
                    return answer.top>=viewport.top-1 && answer.bottom<=viewport.bottom+1;
                }),'Completing a long live turn must leave the answer in view');
                assert.ok(await reply.evaluate((node:HTMLElement) => node.querySelector('.message-activity-panel')!.getBoundingClientRect().bottom
                    <= node.querySelector('.message-content')!.getBoundingClientRect().top+1));
                await panel.locator(':scope > summary').press('Enter');
                await closedActions(panel,count+1);
                await checkExplanations(count+1);
                await header.press('Enter');
                await verifySelected();
                await target.scrollIntoViewIfNeeded();
                await layout(ui,screenshot+'-'+width);
                await header.press('Enter');
                assert.equal(await panel.locator('.trace-output:visible,.progress-outcome:visible').count(),0);
                await checkPartial(false);
                const partialHeader = rows.nth(count).locator('summary.trace-tool-header');
                const receipt = ui.waitForResponse((response:any)=>new URL(response.url()).pathname==='/api/evidence/'+evidenceId);
                await partialHeader.press('Enter');
                await partial.locator('.trace-output').waitFor();
                assert.equal((await receipt).status(),200);
                if (hasMore) await toggle.waitFor();
                await settled(ui);
                await checkPartial(true);
                if (!hasMore) assert.equal(await toggle.count(),0);
                else {
                    const more = language==='en' ? 'Show full output' : 'Mostra output completo';
                    const less = language==='en' ? 'Hide full output' : 'Nascondi output completo';
                    const checkToggle = async (expanded:boolean) => {
                        await checkPartial(true);
                        assert.equal(await toggle.count(),1);
                        assert.equal(await toggle.textContent(),expanded?less:more);
                        assert.equal(await toggle.getAttribute('aria-expanded'),String(expanded));
                        assert.equal(await toggle.getAttribute('aria-controls'),await partial.locator('.trace-tool-body').getAttribute('id'));
                        assert.equal(await partial.locator('.trace-output').textContent(),expanded?recorded:lastRead.output);
                        assert.ok(await toggle.evaluate((b:HTMLElement)=>b.ownerDocument.activeElement===b && b.scrollWidth<=b.clientWidth+1));
                    };
                    await toggle.focus();
                    await checkToggle(false);
                    await toggle.press('Enter');
                    await checkToggle(true);
                    await toggle.press('Space');
                    await checkToggle(false);
                }
                await partialHeader.press('Enter');
                await checkPartial(false);
                await ui.goto('about:blank');
            }
            return {widths,initialActions:count,finalActions:count+1,initiallyClosed:true,onlySelectedLoaded:true,
                reversibleFullOutput:['it','en'],partialOutputLabelAbsent:true,outcomeOnlyInOpenAction:['it','en'],recordedOutputOnlyWhenLonger:true,
                explanationsWithoutSummary:{live:count,updated:count+1,reopened:count+1},publicStepsPreserved:true,updatedReadTotalLines:89,
                naturalLiveHeight:true,retainedOnUpdate:true,focusPreserved:true,collapsedOnCompletion:true,
                reopenedAfterCompletion:true,finalReplyVisible:true,activityBeforeAnswer:true};
        } finally {
            await ui.close();
            application!.store.remove('evidence',evidenceId);
            application!.store.remove('run',runId);
            application!.store.remove('conversation',conversationId);
            await switchLanguage(page,originalLanguage);
        }
    });
    await check('long-chat-opens-on-the-latest-reply', async () => {
        const chat = application!.store.put<Conversation>('conversation', {
            id: 'qa-long-transcript', ownerId: user.id, projectId: project.id, title: 'Conversazione lunga di prova',
            createdAt: now(), updatedAt: now(),
            messages: Array.from({length: 32}, (_, index) => ({
                id: `qa-transcript-turn-${index}`, role: index % 2 === 0 ? 'user' : 'assistant',
                text: `Messaggio di prova ${index + 1} della conversazione.`, createdAt: now(), status: index === 31 ? 'streaming' : 'complete',
            })),
        });
        const latest = chat.messages.at(-1)!;
        const thread = await context.newPage();
        observe(thread, 'latest-reply');
        const assertAtLatest = async () => {
            await thread.locator(`[data-message-id="${latest.id}"]`).waitFor();
            await settled(thread);
            const position = await thread.locator('#messages').evaluate((node: HTMLElement) => ({
                remaining: node.scrollHeight - node.clientHeight - node.scrollTop,
                scrollable: node.scrollHeight - node.clientHeight,
            }));
            assert.ok(position.scrollable > 1000, 'Fixture must overflow the transcript viewport');
            assert.ok(position.remaining <= 2, `Transcript failed to open at its latest turn: ${JSON.stringify(position)}`);
        };
        try {
            await thread.goto(`${origin}/control#view=control&project=${project.id}&conversation=${chat.id}`);
            await assertAtLatest();
            const viewport = thread.viewportSize()!;
            await thread.setViewportSize({width:320,height:450});
            await assertAtLatest();
            await thread.setViewportSize(viewport);
            await assertAtLatest();

            const composer = thread.locator('#message-input');
            const draft = Array(25).fill('Bozza da conservare durante lo streaming').join('\n');
            await composer.fill(draft);
            await assertAtLatest();
            const scrollback = await thread.locator('#messages').evaluate((node: HTMLElement) => {
                node.scrollTop = 450;
                return node.scrollTop;
            });
            await settled(thread);
            await thread.setViewportSize({...viewport,height:500});
            await settled(thread);
            assert.equal(await thread.locator('#messages').evaluate((node: HTMLElement) => node.scrollTop), scrollback);
            await thread.setViewportSize(viewport);
            const delta = '\n\n' + Array.from({length: 12}, () => 'Nuovo testo del turno in streaming.').join('\n\n');
            // A late packet for a settled turn must not reopen that answer.
            const settledReply = chat.messages.at(-3)!;
            application!.store.emit({ownerId: user.id, projectId: project.id, type: 'message.delta',
                data: {messageId: settledReply.id, offset: settledReply.text.length, delta: 'Late packet'}});
            application!.store.emit({ownerId: user.id, projectId: project.id, type: 'message.delta',
                data: {messageId: latest.id, offset: latest.text.length, delta}});
            await thread.locator(`[data-message-id="${latest.id}"].pending`).filter({hasText:'Nuovo testo del turno in streaming.'}).waitFor();
            const previous = thread.locator(`[data-message-id="${settledReply.id}"]`);
            assert.equal(await previous.count(),1);
            assert.doesNotMatch(await previous.innerText(),/Late packet/u);
            assert.equal(await previous.evaluate((node:HTMLElement)=>node.classList.contains('pending')),false);
            assert.equal(await thread.locator('#messages').evaluate((node: HTMLElement) => node.scrollTop), scrollback);
            assert.equal(await composer.inputValue(), draft);
            assert.equal(await composer.evaluate((node: HTMLElement) => node === document.activeElement), true);

            const choose = async (id: string) => {
                if (!await thread.locator('#history').isVisible()) await thread.locator('#wb-activitybar [data-activity="conversations"]').click();
                await thread.locator(`#history [data-conversation-id="${id}"]`).click();
            };
            await choose(conversation.id);
            await thread.locator('[data-message-id="qa-user-message"]').waitFor();
            await choose(chat.id);
            await assertAtLatest();
            return {opening:'direct link and conversation list', resizeKeepsLatest:true, scrollbackPreserved:true, draftAndFocusPreserved:true, modelCalls:0};
        } finally {
            await thread.close();
            application!.store.remove('conversation', chat.id);
        }
    });
    await check('stream-preserves-earlier-reading-and-focus',async()=>{
        const stored=application!.store.require<Conversation>('conversation',conversation.id);
        stored.messages.push({id:'qa-streamed-message',role:'assistant',text:'Stream fixture:',createdAt:now(),status:'streaming'});
        application!.store.put('conversation',stored);
        application!.store.emit({ownerId:user.id,projectId:project.id,type:'state.changed'});
        await page.locator('[data-message-id="qa-streamed-message"]').waitFor();
        const old=page.locator('[data-message-id="qa-assistant-message"]');
        const handle=await old.elementHandle();
        const panel = old.locator('details.model-progress');
        const action = panel.locator('details.trace-tool');
        await panel.locator(':scope > summary').click();
        await action.locator(':scope > summary').press('Enter');
        await action.locator('.trace-tool-body').waitFor();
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
        assert.equal(await panel.evaluate((node:HTMLDetailsElement)=>node.open),true);
        assert.equal(await action.evaluate((node:HTMLDetailsElement)=>node.open),true);
        assert.equal(await action.locator(':scope > summary').evaluate((node:HTMLElement)=>node===document.activeElement),true);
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
            const field = page.locator('#message-input');
            const before = await field.evaluate((input:HTMLTextAreaElement) => {
                input.blur();
                const style = getComputedStyle(input.form!);
                return {border:style.borderColor, shadow:style.boxShadow};
            });
            await field.click();
            const focused = await field.evaluate((input:HTMLTextAreaElement) => {
                const style = getComputedStyle(input.form!);
                return {border:style.borderColor, shadow:style.boxShadow, outline:getComputedStyle(input).outlineStyle, focused:document.activeElement===input};
            });
            assert.deepEqual(focused,{...before,outline:'none',focused:true});
            const result = await layout(page, `chat-${width}-${theme}`);
            const bubbles = await page.evaluate(() => {
                const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON();
                return {
                    prompt: bounds('#messages .message.user'),
                    reply: bounds('#messages .message.assistant:not(.service)'),
                    composer: bounds('#composer'),
                };
            });
            const { prompt, reply, composer } = bubbles;
            assert.ok(Math.abs(reply.left - composer.left) <= 1 && Math.abs(reply.right - composer.right) <= 1,
                `Model reply should span the composer: ${JSON.stringify(bubbles)}`);
            assert.ok(Math.abs(prompt.right - composer.right) <= 1 && prompt.width <= composer.width * 0.95,
                `User prompt should be narrower and right-aligned: ${JSON.stringify(bubbles)}`);
            const alignment = await page.evaluate(() => {
                const mark = document.querySelector('.wb-mark')!.getBoundingClientRect();
                const glyph = document.querySelector('.wb-mark .product-logo')!.getBoundingClientRect();
                const selects = [...document.querySelectorAll<HTMLSelectElement>('.composer-choice select')];
                return {
                    markOffsetX: (glyph.left + glyph.right - mark.left - mark.right) / 2,
                    markOffsetY: (glyph.top + glyph.bottom - mark.top - mark.bottom) / 2,
                    selectAlignment: selects.filter(select => getComputedStyle(select).appearance === 'base-select')
                        .map(select => getComputedStyle(select).alignItems),
                };
            });
            assert.ok(Math.abs(alignment.markOffsetX) <= 1 && Math.abs(alignment.markOffsetY) <= 1,
                `Workbench mark off center: ${JSON.stringify(alignment)}`);
            for (const axis of alignment.selectAlignment) assert.equal(axis, 'center');
            const table = await page.locator('[data-message-id="qa-assistant-message"] .message-table-scroll').evaluate((wrapper: HTMLElement) => ({
                visible: wrapper.clientWidth,
                content: wrapper.scrollWidth,
                headerLines: [...wrapper.querySelectorAll('th')].map(cell => {
                    const range = document.createRange();
                    range.selectNodeContents(cell);
                    return range.getClientRects().length;
                }),
            }));
            assert.deepEqual(table.headerLines, [1, 1, 1, 1, 1]);
            if (width === 320) assert.ok(table.content > table.visible, 'Wide table should scroll inside the reply');
            for (const selector of ['#message-input', '#send']) {
                assert.ok(await page.locator(selector).isVisible(), `${selector} hidden`);
                const box = await page.locator(selector).boundingBox();
                assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `${selector} outside viewport`);
            }
            return result;
        });
        await check(`picker-smart-${width}`,async()=>{
            const modelPicker=page.locator('#model-picker');
            const original=await modelPicker.innerText();
            const dialog=page.locator('.model-choice-dialog[open]');
            await modelPicker.click();
            await dialog.getByRole('tab',{name:'Se il modello è occupato'}).click();
            const smart=dialog.getByRole('radio',{name:'Gestione intelligente',exact:true});
            if(width===1366) assert.ok(await smart.isChecked());
            await smart.check();
            assert.ok(await dialog.getByRole('radio',{name:'Bilanciato',exact:true}).isChecked());
            assert.equal(await dialog.locator('[name=reevaluateSeconds]').inputValue(),'30');
            assert.equal(await dialog.locator('[name=reservePercent]').inputValue(),'10');
            await dialog.getByRole('radio',{name:'Solo locale',exact:true}).check();
            assert.ok(await dialog.locator('[name=reservePercent]').isDisabled());
            await dialog.getByRole('radio',{name:'Preferisci locale',exact:true}).check();
            assert.ok(await dialog.locator('[name=reservePercent]').isEnabled());
            await dialog.locator('[name=parallel]').uncheck();
            await layout(page,`picker-smart-${width}`);
            if (width===1366) {
                await dialog.getByRole('button',{name:'Solo prossimo turno',exact:true}).click();
                await dialog.waitFor({state:'detached'});
                assert.match(await modelPicker.innerText(),/Prossimo turno/);
                await modelPicker.click();
                await dialog.getByRole('tab',{name:'Se il modello è occupato'}).click();
                assert.ok(await dialog.getByRole('radio',{name:'Preferisci locale',exact:true}).isChecked());
                assert.equal(await dialog.locator('[name=parallel]').isChecked(),false);
                await dialog.getByRole('button',{name:'Usa le regole predefinite',exact:true}).click();
            } else await page.keyboard.press('Escape');
            await dialog.waitFor({state:'detached'});
            assert.equal(await modelPicker.innerText(),original);
            return {smartPreferences:true,localOnlyDisablesCloudQuota:true,temporaryAndReset:width===1366};
        });
        await check(`picker-routing-${width}`,async()=>{
            await page.locator('#model-picker').click();
            const dialog=page.locator('.model-choice-dialog');
            const modelDefault = dialog.locator('.default-checkbox-label');
            for (const checked of [false, true]) {
                if (checked) await modelDefault.locator('strong').click();
                assert.equal(await modelDefault.locator('input').isChecked(), checked);
                assert.ok(await modelDefault.evaluate((label: HTMLElement) => {
                    const style = getComputedStyle(label);
                    return ['top','right','bottom','left'].every(side =>
                        style.getPropertyValue(`border-${side}-style`) === 'solid' &&
                        style.getPropertyValue(`border-${side}-width`) === '1px' &&
                        style.getPropertyValue(`border-${side}-color`) !== 'rgba(0, 0, 0, 0)');
                }));
            }
            await modelDefault.locator('input').press('Space');
            assert.equal(await modelDefault.locator('input').isChecked(), false);
            const search = dialog.locator('input[type=search]');
            const modelsTab = dialog.getByRole('tab',{name:'Modelli',exact:true});
            const rulesTab = dialog.getByRole('tab',{name:'Se il modello è occupato',exact:true});
            assert.equal(await modelsTab.getAttribute('aria-selected'),'true');
            assert.equal(await dialog.locator('.routing-editor').isVisible(),false);
            const groups = dialog.locator('details[data-model-section]');
            assert.ok(await groups.count() > 0);
            assert.equal(await dialog.locator('details[data-model-section][open]').count(),0);
            const closedMarker = { drawn:true, nativeMarkerHidden:true, redundantMarker:false, angle:-45 };
            const openMarker = { ...closedMarker, angle:45 };
            const firstGroup = groups.first();
            const summary = firstGroup.locator(':scope > summary');
            const count = await groups.count();
            for (let index = 0; index < count; index++)
                assert.deepEqual(await page.evaluate(modelGroupMarker, index), closedMarker);
            await summary.press('Enter');
            assert.equal(await firstGroup.getAttribute('open'),'');
            await settled(page);
            assert.deepEqual(await page.evaluate(modelGroupMarker, 0), openMarker);
            await layout(page, `picker-model-group-open-${width}`);
            await summary.click();
            assert.equal(await firstGroup.getAttribute('open'),null);
            await settled(page);
            assert.deepEqual(await page.evaluate(modelGroupMarker, 0), closedMarker);
            assert.ok(await dialog.locator('.team-auto-option').evaluate((card:HTMLElement)=>{
                const box=card.getBoundingClientRect();
                const text=card.querySelector('.model-choice-text')!.getBoundingClientRect();
                return box.height>=76 && text.top>=box.top+12 && text.bottom<=box.bottom-12;
            }));
            await search.click();
            assert.equal(await search.evaluate((input:HTMLElement)=>getComputedStyle(input).outlineStyle),'none');
            await search.press('Tab');
            assert.ok(await dialog.locator('.model-origin-filter [data-origin-filter="all"]').evaluate((button:HTMLElement)=>
                document.activeElement===button && getComputedStyle(button).outlineStyle==='solid'));
            const readOriginFilter = (row: HTMLElement) => {
                const {left, right} = row.getBoundingClientRect();
                const search = row.parentElement!.querySelector('input[type="search"]')!.getBoundingClientRect();
                const buttons = Array.from(row.querySelectorAll('button'), button => {
                    const box = button.getBoundingClientRect();
                    return { left: box.left, right: box.right, top: box.top, height: box.height, width: box.width, overflow: button.scrollWidth - button.clientWidth };
                });
                return { left, right, searchLeft: search.left, searchRight: search.right, buttons };
            };
            const originFilter: ReturnType<typeof readOriginFilter> = await dialog.locator('.model-origin-filter').evaluate(readOriginFilter);
            const [all, cloud, local] = originFilter.buttons;
            assert.ok(all && cloud && local && originFilter.buttons.length === 3);
            assert.ok(originFilter.buttons.every(button => Math.abs(button.top - all.top) <= 1 &&
                Math.abs(button.height - all.height) <= 1 && Math.abs(button.width - all.width) <= 1 && button.overflow <= 1));
            assert.ok(Math.abs(originFilter.left - originFilter.searchLeft) <= 1 && Math.abs(originFilter.right - originFilter.searchRight) <= 1);
            assert.ok(Math.abs(all.left - originFilter.left) <= 1 && Math.abs(local.right - originFilter.right) <= 1 &&
                Math.abs((cloud.left - all.right) - (local.left - cloud.right)) <= 1);
            await search.fill('fixture-only');
            assert.ok(await dialog.locator('details[data-model-section][open]').count() > 0);
            await modelsTab.focus();
            await modelsTab.press('ArrowRight');
            assert.equal(await rulesTab.getAttribute('aria-selected'),'true');
            assert.equal(await search.isVisible(),false);
            const routing=dialog.locator('section.routing-editor');
            assert.ok(await routing.getByRole('group',{name:'Comportamento'}).isVisible());
            assert.equal(await routing.locator('details, select').count(),0);
            const modes = routing.locator('.routing-strategy input[type=radio]');
            assert.deepEqual(await modes.evaluateAll((choices:HTMLInputElement[])=>choices.map(input=>input.value)),['intelligent','pinned','same-model','auto']);
            if (width===1366) assert.ok(await modes.first().isChecked());
            await routing.getByRole('radio',{name:'Account diverso',exact:true}).check();
            await routing.getByRole('radio',{name:'Attendi il modello',exact:true}).check();
            assert.equal(await routing.locator('.routing-alternatives').isVisible(),false);
            await routing.getByRole('radio',{name:'Alternativa autorizzata',exact:true}).check();
            await routing.getByRole('radio',{name:'Costo stimato minore',exact:true}).check();
            await dialog.locator('.fallback-choices input').first().check();
            assert.ok(await routing.locator('.routing-optimization input[value="least-cost"]').isChecked());
            assert.ok(await routing.evaluate((editor: HTMLElement) => {
                const controls = [...editor.querySelectorAll<HTMLInputElement>('input:is([type=checkbox], [type=radio])')].filter(input => input.getClientRects().length);
                const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
                return controls.length > 1 && controls.every(input => {
                    const box = input.getBoundingClientRect();
                    return Math.abs(box.width - size) <= 1 && Math.abs(box.height - size) <= 1;
                });
            }), 'radio buttons and checkboxes have a common square hit area');
            await layout(page,`picker-routing-${width}`);
            await dialog.getByRole('button',{name:'Scegli un modello',exact:true}).click();
            assert.equal(await search.inputValue(),'fixture-only');
            assert.equal(await dialog.getByRole('tabpanel',{name:'Modelli'}).isVisible(),true);
            await search.clear();
            assert.equal(await dialog.locator('details[data-model-section][open]').count(),0);
            const defaultRow = dialog.locator('.default-checkbox-label');
            assert.ok(await defaultRow.evaluate((label:HTMLElement)=>{
                const row = label.getBoundingClientRect(), checkbox = label.querySelector('input')!.getBoundingClientRect();
                return checkbox.right <= row.right - 8 && checkbox.left >= row.right - 30 && Math.abs(checkbox.top + checkbox.height / 2 - row.top - row.height / 2) <= 1;
            }));
            await defaultRow.click();
            assert.ok(await defaultRow.locator('input').isChecked());
            await defaultRow.click();
            assert.doesNotMatch(await dialog.innerText(),/Claude personale vale per questa conversazione/);
            assert.equal(await dialog.getByRole('button',{name:'Collega un account',exact:true}).isVisible(),true);
            await layout(page,`picker-catalogue-${width}`);
            await rulesTab.click();
            assert.ok(await routing.getByRole('radio',{name:'Costo stimato minore',exact:true}).isChecked());
            await dialog.getByRole('button',{name:'Applica alla chat',exact:true}).click();
            await dialog.waitFor({state:'detached'});
            return {dedicatedRoutingSection:true,automaticOptionFits:true,collapsedProviderGroups:true,singleGroupChevron:true,searchExpandsMatches:true,keyboardTabs:true,draftAcrossTabs:true,fixedAccountExplicit:true,authorizedPoolExplicit:true,leastCostSelectable:true,projectDefaultRow:true,equalWidthOriginFilters:true,modelCalls};
        });
        await check(`wizard-${width}-keyboard-and-presets`, async () => {
            await navigate(page, 'connections');
            const trigger = page.locator('#quick-connect');
            await trigger.press('Enter');
            const dialog = page.locator('.connection-dialog'); await dialog.waitFor({ state: 'visible' });
            for (const preset of ['codex', 'antigravity', 'openai', 'custom']) {
                await dialog.locator(`[data-preset="${preset}"]`).click();
                assert.equal(await dialog.getByLabel('API key', { exact: true }).isVisible(), preset === 'openai' || preset === 'custom');
                assert.equal(await dialog.getByLabel('Indirizzo del servizio', { exact: true }).isVisible(), preset === 'custom');
            }
            const result = await layout(page, `wizard-${width}`);
            if (width <= 480) {
                const body = dialog.locator('.dialog-body');
                const header = dialog.locator('.dialog-header');
                assert.equal(await dialog.locator('.dialog-back').isVisible(),false);
                const top = await header.evaluate((element: HTMLElement) => element.getBoundingClientRect().top);
                await body.evaluate((element: HTMLElement) => { element.scrollTop = element.scrollHeight; });
                assert.ok(await body.evaluate((element: HTMLElement) => element.scrollTop > 0));
                assert.equal(await header.evaluate((element: HTMLElement) => element.getBoundingClientRect().top),top);
                assert.ok(await header.getByRole('button',{name:'Chiudi',exact:true}).isVisible());
            }
            await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
            await page.locator('#quick-connect:focus').waitFor();
            await navigate(page, 'control');
            if (width <= 720) {
                const toggle = page.locator('#wb-toggle-sidebar');
                assert.equal(await toggle.evaluate((button: HTMLElement) => button.parentElement?.id), 'wb-statusbar');
                const closed = await toggle.boundingBox();
                assert.ok(closed && closed.x <= 1 && Math.abs(closed.y + closed.height - page.viewportSize().height) <= 1);
                await toggle.click();
                assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
                assert.equal(await toggle.evaluate((button: HTMLElement) => button.parentElement?.id), 'navigation-sidebar');
                const open = await toggle.boundingBox();
                assert.ok(open && open.x <= 1 && Math.abs(open.y + open.height - page.viewportSize().height) <= 1);
                assert.equal(await page.locator('.workspace').evaluate((area: HTMLElement) => area.inert), true);
                await page.locator('#close-navigation').focus(); await page.keyboard.press('Shift+Tab');
                assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.sidebar')), true);
                await page.keyboard.press('Escape');
                assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
                assert.equal(await toggle.evaluate((button: HTMLElement) => button.parentElement?.id), 'wb-statusbar');
                assert.equal(await page.evaluate(() => document.activeElement?.id), 'wb-toggle-sidebar');
            }
            return result;
        });
        // Always restore a known state after a failed dialog assertion, so other viewports still run.
        await page.keyboard.press('Escape');
        await check(`readiness-${width}`, async () => {
            await navigate(page, 'connections');
            await page.locator('#page-view > .room-users:first-child #room-users-open').click();
            const people = page.locator('.users-dialog[open]');
            await people.waitFor();
            assert.match(await people.locator('.room-user').first().innerText(),/Operatore QA/);
            assert.equal(await people.locator('form').count(),0);
            await layout(page, `control-room-people-${width}`);
            await page.keyboard.press('Escape');
            const details = page.locator('.account-connection-details:has(.model-tag)').first();
            await details.waitFor();
            if (await details.getAttribute('open') === null) await details.locator('summary').click();
            await details.locator('.model-tag').first().click();
            await page.locator('.connection-readiness summary').click();
            assert.ok((await page.locator('.connection-readiness').innerText()).includes('Non ancora verificato'));
            const result = await layout(page, `readiness-${width}`);
            const settings = page.locator('.model-settings-dialog .model-routing');
            if (await settings.count()) {
                if (await settings.getAttribute('open') === null) await settings.locator('summary').click();
                await layout(page, `model-routing-${width}`);
            }
            await page.keyboard.press('Escape'); return result;
        });
        await page.keyboard.press('Escape');
        await check(`catalog-agents-workspace-guide-${width}`, async () => {
            await navigate(page, 'models');
            const search = page.locator('#catalog-search');
            await search.fill('');
            await search.fill('fixture-only');
            await page.locator('[data-catalog-route]').first().waitFor();
            await layout(page, `catalog-${width}`);
            await navigate(page, 'agents');
            await page.locator('[data-role-definition]').first().waitFor();
            assert.equal(await page.locator('[data-agent-role], [data-role-definition]').count(), 4);
            assert.equal(await page.locator('[data-agent-role=primary], [data-agent-role=reviewer]').count(), 2);
            const intro = page.locator('#page-view .project-page-heading');
            const description = await intro.locator('p').boundingBox();
            const action = await intro.getByRole('button').first().boundingBox();
            assert.ok(description && action);
            if (width <= 480) {
                assert.ok(action.y >= description.y + description.height && Math.abs(action.x - description.x) <= 1,
                    'on narrow panels project actions follow the introduction on its left edge');
            } else {
                assert.ok(action.x >= description.x + description.width,
                    'on wide panels project actions sit alongside the introduction');
            }
            await layout(page, `agents-${width}`);
            await navigate(page, 'workspace');
            await page.locator('.workspace-git').waitFor();
            await layout(page, `workspace-${width}`);
            await navigate(page, 'manual');
            assert.equal(await page.locator('.guide-index [aria-current="page"]').getAttribute('data-topic'), 'workbench');
            await page.locator('.guide-search input').fill('Hydrogen');
            await page.locator('.guide-search input').press('Enter');
            await layout(page, `guide-${width}`);
            const enlarge = page.getByRole('button', { name: 'Ingrandisci la schermata' });
            await enlarge.click();
            const screenshot = page.locator('.guide-image-dialog[open]');
            await screenshot.locator('.dialog-header h2').waitFor();
            await screenshot.locator('.dialog-body img').waitFor();
            await layout(page, `guide-screenshot-${width}`);
            await page.keyboard.press('Escape');
            await screenshot.waitFor({ state: 'hidden' });
            assert.equal(await enlarge.evaluate((button: Element) => button === document.activeElement), true);
            return { visibleRoles: 4, searchableCatalog: true, searchableManual: true, guideDialog: true };
        });
        await check(`registered-servers-and-project-surfaces-${width}`, async () => {
            for (const view of ['servers','knowledge','releases','journey']) {
                await navigate(page, view);
                assert.ok(await page.locator('#page-title').innerText());
                await layout(page, view + '-' + width);
            }
            await navigate(page,'servers');
            const management = page.locator('#page-view .servers-page');
            await management.getByRole('button',{name:'Guida ai server',exact:true}).click();
            const guide = page.locator('.guide-article');
            await guide.getByText('Verificare e usare un server',{exact:true}).waitFor();
            await guide.getByRole('button',{name:/Apri Gestisci server/}).click();
            await management.locator('.wb-server-machine').first().waitFor();
            await navigate(page, 'manual');
            assert.equal(await page.locator('.guide-index [aria-current="page"]').getAttribute('data-topic'), 'workbench');
            await navigate(page, 'servers');
            assert.equal(await management.getByRole('button',{name:'Usa nel progetto',exact:true}).count(),0);
            return {views:4, registeredServerGuideRoundTrip:true};
        });
        await check(`infrastructure-${width}`, async () => {
            await navigate(page, 'infrastructure');
            const result = await layout(page, `infrastructure-${width}`);
            await page.locator('.node-card .node-open').first().click();
            const nodeDialog = page.locator('dialog.cluster-node-dialog');
            await nodeDialog.locator('.network-details').waitFor();
            await layout(page,`cluster-node-popup-${width}`);
            await page.keyboard.press('Escape');
            await nodeDialog.waitFor({state:'detached'});
            return result;
        });
    }
    await check('cluster-network-reading-survives-live-telemetry',async () => {
        await navigate(page,'infrastructure');
        const links = page.locator('#cluster-links');
        assert.equal(await links.getAttribute('open'), null);
        assert.equal(await page.locator('#page-view .activity-flow').count(), 0);
        await links.locator('summary').click();
        const openNode = page.locator('.node-card .node-open').first();
        await openNode.click();
        const nodeDialog = page.locator('dialog.cluster-node-dialog');
        const network = nodeDialog.locator('.network-details');
        const previous = await network.elementHandle();
        application!.broadcastTelemetry();
        await page.waitForFunction((old:HTMLElement) => !old.isConnected,previous);
        assert.ok(await network.isVisible());
        await page.keyboard.press('Escape');
        await nodeDialog.waitFor({state:'detached'});
        assert.ok(await openNode.evaluate((node:HTMLElement)=>node.ownerDocument.activeElement===node));
        const table = page.locator('#route-availability .table-wrap').first();
        await table.focus();
        const oldTable = await table.elementHandle();
        application!.broadcastTelemetry();
        await page.waitForFunction((old:HTMLElement) => !old.isConnected,oldTable);
        assert.equal(await table.evaluate((node:HTMLElement) => node.ownerDocument.activeElement === node),true);
        assert.notEqual(await links.getAttribute('open'), null);
        return {expandedNetworkPreserved:true,keyboardFocusOnScrollableTable:true,configuredLinksRemainOpen:true};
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
        await page.goto(controlUrl);
        await page.locator('#message-input').waitFor();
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
        await page.locator('.journey-run-heading h2').filter({ hasText: shortConversationTitle(conversation.title) }).waitFor();
        assert.doesNotMatch(await page.locator('.journey-summary').innerText(), /Fixture 000/);
        await page.getByRole('button', { name: 'Leggi la richiesta', exact: true }).click();
        await page.locator('dialog[open]').getByText(/Fixture 000 · modulo condiviso/u).waitFor();
        await page.keyboard.press('Escape');
        const downloadPromise = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Dossier consegna', exact: true }).click();
        const download = await downloadPromise;
        const dossier = JSON.parse(await readFile(await download.path(), 'utf8'));
        assert.ok(JSON.stringify(dossier).includes('qa-run-000'));
        assert.ok(JSON.stringify(dossier).includes('qa-evidence'));
        await layout(page, 'journey-1366');
        const journeyOverview = page.locator('.journey-overview');
        await checkPanelPair(journeyOverview, true);
        for (const width of [390, 320, 480]) {
            await page.setViewportSize({ width, height: 844 });
            await layout(page, `journey-${width}`);
            await checkPanelPair(journeyOverview, false);
        }
        return { oldestRunReached: true, historyRows, pages, dossierContainsRunAndEvidence: true };
    });
    await check('server-persisted-draft-across-browser-tabs', async () => {
        await navigate(page, 'control');
        const draft = 'Bozza QA da continuare in un’altra interfaccia; non inviare al modello.';
        const saved = page.waitForResponse((response: any) => response.url().endsWith(`/drafts/${conversation.id}`)
            && response.request().method() === 'PUT' && response.request().postDataJSON().text === draft);
        await page.locator('#message-input').fill(draft);
        assert.equal((await saved).status(),200);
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
    await check('conversation-branch-starts-at-the-previewed-message', async () => {
        const source = application!.store.put<Conversation>('conversation', {
            id: 'qa-branch-source', ownerId: user.id, projectId: project.id, title: 'Release notes', createdAt: now(), updatedAt: now(),
            messages: ['Outline', 'First draft', 'Revised draft'].map((text, i) => ({
                id: 'branch-turn-' + i, role: i === 1 ? 'assistant' : 'user', text, createdAt: now(), status: 'complete',
            })),
        });
        const reader = await context.newPage(); observe(reader, 'branch-reader');
        try {
            await reader.goto(`${origin}/control#project=${project.id}&conversation=${source.id}&view=control`);
            await reader.locator('#chat-options').click();
            await reader.locator('#branch-thread').click();
            const dialog = reader.locator('.branch-dialog');
            assert.equal(await dialog.locator('.branch-source-title').innerText(), source.title);
            await dialog.locator('select[name="messageId"]').selectOption(source.messages[1]!.id);
            assert.ok((await dialog.locator('.branch-preview').innerText()).includes('First draft'));
            const [response] = await Promise.all([
                reader.waitForResponse((response: any) => response.url().endsWith('/conversations/' + source.id + '/branch') && response.request().method() === 'POST'),
                dialog.locator('button[type="submit"]').click(),
            ]);
            assert.equal(response.status(), 201);
            const branch: Conversation = await response.json();
            assert.deepEqual(branch.messages.map(message => message.id), source.messages.slice(0, 2).map(message => message.id));
            const originLink = reader.locator('#chat-branch-origin button');
            await originLink.waitFor({state: 'visible'});
            const parentSaved = reader.waitForResponse((reply: any) => reply.url().endsWith('/api/me/position')
                && reply.request().method() === 'PATCH' && reply.request().postDataJSON().conversationId === source.id);
            await originLink.click();
            assert.equal((await parentSaved).status(), 200);
            await reader.waitForFunction((id: string) => (document.activeElement as HTMLElement)?.dataset.messageId === id, source.messages[1]!.id);
            return {copied: branch.messages.length, original: source.messages.length, originMessage: source.messages[1]!.id};
        } finally { await reader.close(); }
    });
    await check('upload-stays-with-originating-rc-during-navigation', async () => {
        const nextProject = application!.store.put<Project>('project', { ...project, id: 'qa-project-second-rc', name: 'Second RC · upload canary', createdAt: now(), updatedAt: now() });
        application!.store.put<Conversation>('conversation', { id: 'qa-thread-second-rc', ownerId: user.id, projectId: nextProject.id, title: 'Second RC', createdAt: now(), updatedAt: now(), messages: [] });
        const uploader = await context.newPage(); observe(uploader, 'upload-navigation');
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        let received!: (value: { id: string; encoding?: string; mime?: string }) => void;
        const accepted = new Promise<{ id: string; encoding?: string; mime?: string }>(resolve => { received = resolve; });
        await uploader.route('**/api/artifacts', async (route: any) => {
            const response = await route.fetch(); received(await response.json());
            await gate; await route.fulfill({ response });
        });
        try {
            await uploader.goto(controlUrl, { waitUntil: 'domcontentloaded' });
            await uploader.waitForFunction((id: string) => document.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId === id, project.id);
            await uploader.locator('#attach-file').click();
            const attach = uploader.getByRole('dialog', { name: 'Allega file', exact: true });
            assert.match(await attach.innerText(), /PDF, DOCX e immagini/);
            assert.match(await uploader.locator('#file-input').getAttribute('accept'), /\.pdf,\.docx,\.png/);
            const [chooser] = await Promise.all([
                uploader.waitForEvent('filechooser'),
                attach.getByRole('button', { name: 'Scegli file…', exact: true }).click(),
            ]);
            const screenshot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwTvsPAAJoAZl4K0msAAAAAElFTkSuQmCC', 'base64');
            await chooser.setFiles({ name: 'original-rc.png', mimeType: 'image/png', buffer: screenshot });
            let timer: ReturnType<typeof setTimeout> | undefined;
            const artifact = await Promise.race([accepted, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Upload was not accepted')), 12000); })]).finally(() => clearTimeout(timer));
            assert.equal(artifact.encoding, 'base64');
            assert.equal(artifact.mime, 'image/png');
            const original = await uploader.request.get(origin + `/api/artifacts/${artifact.id}/download`);
            assert.equal(original.status(), 200);
            assert.deepEqual(await original.body(), screenshot);
            await uploader.locator('#wb-toggle-sidebar').click();
            await uploader.locator('#project-select').click();
            await uploader.locator(`.working-folder-picker [data-start-project="${nextProject.id}"]`).click();
            release();
            await uploader.waitForFunction(async (args: { path: string; id: string }) => {
                const response = await fetch(args.path); const draft = await response.json();
                return response.ok && draft.attachmentIds?.includes(args.id);
            }, { path: `/api/projects/${project.id}/drafts/${conversation.id}`, id: artifact.id });
            assert.equal(await uploader.locator('#project-select').getAttribute('data-project-id'), nextProject.id);
            assert.equal(await uploader.locator('#attachments-preview .attachment-chip').count(), 0);
            return { originalDraftRetainedAttachment: true, nextRcAttachmentCount: 0, originalPngPreserved: true, transport: 'HTTP + SQLite with delayed upload response' };
        } finally { release(); await uploader.unrouteAll({ behavior: 'wait' }); await uploader.close(); }
    });
    await check('rc6-history-preview-menu-and-account-actions', async () => {
        const ui = await context.newPage(); observe(ui, 'rc6-ergonomics');
        const longMachine = 'Macchina-del-team-per-la-qualifica-con-nome-esteso-del-laboratorio';
        const longPath = '/home/qa/cartella-con-un-segmento-molto-lungo-che-deve-essere-visibile-anche-nel-pannello-stretto';
        const sharedFolder = application!.store.put<Project>('project', { ...project, id: 'qa-long-folder-metadata',
            ownerId: colleague.user.id, memberIds: [user.id], name: 'Cartella condivisa per le prove d’impaginazione',
            visibility: 'team', editorFolder: { host: longMachine, path: longPath } });
        const originalTarget = application!.config.targets.find(target => target.id === 'qa-ssh')!;
        const originalMachine = originalTarget.resourceMachineId;
        originalTarget.resourceMachineId = 'qa-physical-ssh';
        const aliasTarget = { ...originalTarget, id: 'qa-same-node-alias' };
        application!.config.targets.push(aliasTarget);
        const aliasFolder = application!.store.put<Project>('project', { ...sshProject, id: 'qa-same-machine-folder',
            name: 'Seconda cartella sulla stessa macchina', targetId: aliasTarget.id, workspace: 'team/checkout' });
        try {
            await ui.setViewportSize({width:1440,height:1000});
            await ui.goto(origin + '/control', {waitUntil:'domcontentloaded'});
            const choice = (surface: string, id: string) => ui.locator(`${surface} .working-folder-choice[data-start-project="${id}"]`);
            const projectRow = choice('#native-start', project.id);
            await projectRow.waitFor({state:'visible'});
            const homeFolderNames = await ui.locator('#native-start .working-folder-choice-group h3').allTextContents();
            const sshGroup = choice('#native-start', sshProject.id).locator('xpath=ancestor::section[1]');
            assert.ok(['configured:qa-ssh','configured:qa-same-node-alias'].includes(await sshGroup.getAttribute('data-server-id')));
            assert.equal(await choice('#native-start',aliasFolder.id).locator('xpath=ancestor::section[1]').getAttribute('data-machine-key'),await sshGroup.getAttribute('data-machine-key'));
            assert.equal(await sshGroup.locator('[data-start-project="'+aliasFolder.id+'"]').count(),1);
            const homeSshTitle = await choice('#native-start', sshProject.id).innerText();
            const sharedDetails = async (container: string) => {
                const folder = choice(container, sharedFolder.id);
                assert.equal(await folder.innerText(), sharedFolder.name);
                const row = recordRow(folder);
                await checkRecordLayout(row);
                const dialog = await openRecordDetails(ui, row);
                assert.equal(await dialog.getByRole('heading', { name:sharedFolder.name, exact:true }).count(), 1);
                assert.deepEqual(await readRecordDetails(dialog), {
                    Macchina:longMachine, Percorso:longPath, Creatore:colleague.user.name, Visibilità:'Team',
                });
                assert.equal(await dialog.locator('dd.working-folder-path').evaluate((field: HTMLElement) =>
                    field.scrollWidth <= field.clientWidth + 1), true);
                await layout(ui, `folder-details-${container === '#native-start' ? 'home' : 'picker'}-${ui.viewportSize().width}`);
                await ui.keyboard.press('Escape');
                await dialog.waitFor({state:'hidden'});
                assert.equal(await row.locator('.record-info-button').evaluate((button: HTMLElement) => button === document.activeElement), true);
            };
            for (const width of [320, 1440]) {
                await ui.setViewportSize({width,height:900});
                await checkRecordLayout(recordRow(projectRow));
                await sharedDetails('#native-start');
                assert.equal(await ui.locator('#project-select').getAttribute('data-project-id'), '');
            }
            await projectRow.click();
            const checkPreview = async (list: string) => {
                const row = ui.locator(list).locator('.history-row').filter({ has: ui.locator(`[data-conversation-id="${conversation.id}"]`) });
                const open = row.locator('.history-item');
                assert.equal(await open.innerText(), shortConversationTitle(conversation.title));
                await checkRecordLayout(row);
                const current = await ui.locator('#page-title').textContent();
                const dialog = await openRecordDetails(ui, row);
                assert.equal(await dialog.getByRole('heading', { name:shortConversationTitle(conversation.title), exact:true }).count(), 1);
                const fields = await readRecordDetails(dialog);
                assert.equal(fields.Autore, user.name);
                assert.equal(fields.Visibilità, 'Privata');
                assert.match(fields['Ultimo aggiornamento'] ?? '', /\S/u);
                assert.equal(await dialog.locator('.record-details-list dt .icon').count(),4);
                await layout(ui, `conversation-details-${ui.viewportSize().width}`);
                await ui.keyboard.press('Escape');
                await dialog.waitFor({state:'hidden'});
                assert.equal(await ui.locator('#page-title').textContent(), current);
                await open.focus();
                assert.equal(await ui.locator('[role="tooltip"]:visible').count(), 0);
                assert.equal(await open.locator('[title]').count(), 0);
                return open;
            };
            await ui.setViewportSize({width:320,height:900});
            await checkPreview('#home-history');
            await layout(ui, 'record-history-home-320');
            await ui.setViewportSize({width:1440,height:900});
            const homeChat = await checkPreview('#home-history');
            await layout(ui, 'record-history-home-1440');
            await homeChat.press('Enter');
            const chat = ui.locator('.conversation');
            await chat.locator('[data-message-id="qa-user-message"]').waitFor({state:'visible'});
            assert.equal(await chat.getByText(shortConversationTitle(conversation.title), {exact:true}).count(), 0);
            assert.equal(await chat.getByText(conversation.messages[0].text, {exact:true}).count(), 1);
            assert.equal(await chat.getByRole('heading', {name:'Il tuo orchestratore'}).count(), 0);
            for (const width of [320, 1440]) {
                await ui.setViewportSize({width,height:900});
                assert.equal(await chat.locator('#export-conversation, #context-info, #open-cluster').count(),0);
                assert.equal(await ui.locator('#folder-options-trigger').isVisible(),false);
                assert.equal(await ui.locator('#project-settings').isVisible(),false);
                await ui.locator('#chat-options').press('Enter');
                const options = ui.getByRole('dialog',{name:'Impostazioni della conversazione', exact:true});
                for (const action of ['#export-conversation', '#branch-thread', '#conversation-visibility']) {
                    await options.locator(action).click({trial:true});
                }
                assert.equal(await options.locator('.history-first-message').count(),0);
                await options.getByRole('button',{name:'Rinomina',exact:true}).click();
                const title = options.getByRole('textbox',{name:'Titolo della conversazione'});
                const save = options.getByRole('button',{name:'Salva titolo'});
                await title.fill('Uno due tre quattro cinque sei');
                assert.ok(await save.isDisabled());
                await title.fill('Uno due tre quattro cinque');
                assert.ok(await save.isEnabled());
                await layout(ui, 'rename-chat-' + width);
                await options.locator('.dialog-back').click();
                await options.locator('#chat-rename:focus').waitFor();
                await options.locator('#conversation-visibility').click();
                await ui.getByRole('dialog',{name:'Visibilità conversazione'}).locator('.dialog-back').click();
                await options.locator('#conversation-visibility:focus').waitFor();
                await ui.keyboard.press('Escape');
                assert.equal(await ui.locator(':focus').getAttribute('id'),'chat-options');
            }
            await ui.locator('[data-activity="conversations"]:visible').click();
            const sidebarChat = await checkPreview('#history');
            await layout(ui, 'record-history-sidebar-1440');
            assert.equal(await recordRow(sidebarChat).locator(':scope > button').count(), 2);
            const pickerTrigger = ui.locator('#project-select');
            for (const width of [1440, 320]) {
                await ui.setViewportSize({width,height:900});
                if (!await pickerTrigger.isVisible()) await ui.locator('#wb-toggle-sidebar').click();
                const triggerRow = recordRow(pickerTrigger);
                await checkRecordLayout(triggerRow);
                const activeDetails = await openRecordDetails(ui, triggerRow);
                assert.equal(await activeDetails.getByRole('heading', { name:project.name, exact:true }).count(), 1);
                assert.equal(await pickerTrigger.getAttribute('aria-expanded'), 'false');
                await ui.keyboard.press('Escape');
                await activeDetails.waitFor({state:'hidden'});
                await pickerTrigger.press('Enter');
                const picker = ui.locator('.working-folder-picker');
                await picker.waitFor({state:'visible'});
                assert.equal(await pickerTrigger.getAttribute('aria-expanded'), 'true');
                assert.equal(await ui.locator('dialog[open]').count(), 0);
                const triggerBox = await triggerRow.boundingBox(), pickerBox = await picker.boundingBox();
                assert.ok(triggerBox && pickerBox && Math.abs(triggerBox.x - pickerBox.x) <= 1 &&
                    Math.abs(triggerBox.width - pickerBox.width) <= 1 &&
                    pickerBox.y >= triggerBox.y + triggerBox.height && pickerBox.y <= triggerBox.y + triggerBox.height + 8);
                assert.deepEqual(await picker.locator('.working-folder-choice-group h3').allTextContents(), homeFolderNames);
                assert.equal(await choice('.working-folder-picker', sharedFolder.id).locator('xpath=ancestor::section[1]/h3').innerText(), longMachine);
                const current = choice('.working-folder-picker', project.id);
                assert.equal(await current.getAttribute('aria-current'), 'true');
                assert.equal(await current.innerText(), project.name);
                const info = recordRow(current).locator(':scope > .record-info-button');
                await checkSeparatorContrast(info, 'borderInlineStartColor');
                await info.hover();
                await checkSeparatorContrast(info, 'borderInlineStartColor');
                const remote = choice('.working-folder-picker', sshProject.id);
                assert.equal(await remote.innerText(), homeSshTitle);
                await checkRecordLayout(recordRow(remote));
                await sharedDetails('.working-folder-picker');
                assert.equal(await pickerTrigger.getAttribute('aria-expanded'), 'true');
                assert.equal(await pickerTrigger.getAttribute('data-project-id'), project.id);
                await layout(ui, `working-folder-picker-${width}`);
                await ui.keyboard.press('End');
                assert.equal(await picker.locator('[data-start-project],[data-create-on-server]').last().evaluate((button: HTMLElement) => button === document.activeElement), true);
                await ui.keyboard.press('Home');
                assert.equal(await picker.locator('[data-start-project],[data-create-on-server]').first().evaluate((button: HTMLElement) => button === document.activeElement), true);
                await ui.keyboard.press('Escape');
                await picker.waitFor({state:'hidden'});
                assert.equal(await ui.locator(':focus').getAttribute('id'), 'project-select');
                await pickerTrigger.click();
                await ui.locator('#wb-context-title').click();
                assert.equal(await pickerTrigger.getAttribute('aria-expanded'), 'false');
            }
            await ui.locator('#close-navigation').click();
            for(const width of [320,480,1440]) {
                await ui.setViewportSize({width,height:900});await navigate(ui,'connections');
                assert.equal(await ui.locator('.accounts-toolbar').evaluate((toolbar:HTMLElement)=>getComputedStyle(toolbar).borderBlockEndWidth),'0px');
                const footers = ui.locator('.connection-card > .provider-actions');
                assert.ok(await footers.count());
                assert.ok(await footers.locator('button').evaluateAll((buttons:HTMLElement[]) => buttons.length > 0 &&
                    buttons.every(button => button.matches('.button') && button.querySelector('svg') &&
                        button.getBoundingClientRect().height >= 28 && button.scrollWidth <= button.clientWidth + 1)));
                const broken=await ui.locator('.connection-card .card-actions button').evaluateAll((buttons:HTMLElement[])=>buttons.flatMap(button=>{
                    const b=button.getBoundingClientRect(),card=button.closest('.connection-card')!.getBoundingClientRect();
                    return b.left<card.left-1||b.right>card.right+1||b.right>innerWidth+1?[button.textContent]:[];
                }));assert.deepEqual(broken,[]);await layout(ui,`rc6-account-actions-${width}`);
            }
            return {titleOnlyRows:true,detailsDialogs:true,groupedByMachine:true,keyboardMenu:true,firstMessageCount:1,workingFolderPickerWidths:[320,1440],accountActionWidths:[320,480,1440]};
        } finally {
            await ui.close();
            application!.store.remove('project', sharedFolder.id);
            application!.store.remove('project', aliasFolder.id);
            application!.config.targets.splice(application!.config.targets.indexOf(aliasTarget), 1);
            originalTarget.resourceMachineId = originalMachine;
        }
    });
    await check('rc6-large-team-inspector-and-zoom', async () => {
        const stamp=now();
        const mission:Run={id:'qa-rc6-large-team',ownerId:user.id,projectId:project.id,conversationId:conversation.id,goal:'RC6 · 128 attività, stato e contesto per ogni agente',mode:'mission',status:'paused',phase:'Fixture di consultazione, nessuna esecuzione',routeId:route.id,createdAt:stamp,updatedAt:stamp,iteration:1,maxIterations:3,maxParallel:8,budget:{callsUsed:0,maxModelCalls:512,outputTokensUsed:0,maxOutputTokens:100000},permissions:{write:false,commands:false,deploy:false},tasks:Array.from({length:128},(_,index)=>({id:'qa-task-'+index,runId:'qa-rc6-large-team',label:'Attività '+index+' · modulo condiviso',role:index%2?'coder':'researcher',instruction:'Fixture di sola consultazione del gruppo '+(index%2?'sviluppo':'ricerca'),routeId:route.id,dependencies:index?[ 'qa-task-'+(index-1) ]:[],status:index<8?'succeeded':'queued',attempt:index<8?1:0,evidenceIds:[],...(index<8?{output:'Risultato di fixture, non una verifica eseguita.'}:{})}))};
        application!.store.put('run',mission);
        const ui=await context.newPage();observe(ui,'rc6-team');
        try {
            await ui.setViewportSize({width:1440,height:1000});
            await ui.goto(`${origin}/control#project=${project.id}&conversation=${conversation.id}&run=${mission.id}&view=control`,{waitUntil:'domcontentloaded'});
            await ui.locator('#team-body .task-counts').filter({hasText:'128'}).waitFor({state:'attached'});
            await ui.locator('#close-team').waitFor({state:'visible'});
            assert.equal(await ui.locator('#wb-toggle-team').getAttribute('aria-expanded'), 'true');
            assert.equal(await ui.locator('.conversation #activity-strip').count(),0);
            const disclosure=ui.locator('#agent-drawer #activity-strip .activity-disclosure');
            assert.equal(await disclosure.evaluate((node:HTMLDetailsElement)=>node.open),false);
            await disclosure.locator('summary').focus();await ui.keyboard.press('Enter');
            await ui.waitForFunction(()=>document.querySelector<HTMLDetailsElement>('#activity-strip .activity-disclosure')?.open);
            const updated=ui.waitForResponse((response:any)=>response.url().includes('/api/bootstrap')&&response.status()===200);
            application!.store.emit({ownerId:user.id,projectId:project.id,type:'state.changed'});await updated;
            await ui.waitForFunction(()=>document.querySelector<HTMLDetailsElement>('#activity-strip .activity-disclosure')?.open&&document.activeElement?.hasAttribute('data-activity-toggle'));
            await ui.keyboard.press('Enter');
            assert.equal(await ui.locator('#team-body .task-card').count(),24);
            await ui.locator('#team-body .task-page-controls').getByRole('button',{name:'Successive',exact:true}).click();
            await ui.locator('#team-body [data-task-id="qa-task-24"]').waitFor();
            await ui.locator('#team-body .task-filter-bar input').fill('Attività 127');
            assert.equal(await ui.locator('#team-body .task-card').count(),1);
            await ui.locator('#team-body [data-task-id="qa-task-127"]').click();
            assert.ok(await ui.locator('#team-body').isHidden());
            assert.ok(await ui.locator('#task-detail').isVisible());
            assert.equal(await ui.locator('#task-detail [data-task-tab="changes"], #task-detail [data-task-tab="evidence"]').count(),0);
            await ui.locator('#task-detail [data-task-tab="discussion"]').click();
            await ui.locator('.task-message-list').waitFor();
            for(const theme of ['dark','light'] as const) {await appearance(ui,theme);await layout(ui,`rc6-team-${theme}-1440`);}
            await ui.locator('.task-detail-back').click();
            assert.ok(await ui.locator('#task-detail').isHidden());
            assert.equal(await ui.evaluate(()=>document.activeElement?.getAttribute('data-task-id')), 'qa-task-127');
            await ui.locator('#close-team').click();
            for(const width of [320,480]) {
                await ui.setViewportSize({width,height:width===320 ? 450 : 900});
                await ui.locator('#wb-toggle-team').click();
                await disclosure.locator('summary').click();
                assert.equal(await disclosure.locator('.activity-node:visible').count(),5);
                await disclosure.locator('[data-activity-node="evidence"]').evaluate((node: HTMLElement) => node.scrollIntoView({ block: 'nearest' }));
                assert.ok(await disclosure.locator('[data-activity-node="evidence"] .activity-copy small').isVisible());
                await layout(ui,`rc6-team-${width}`);
                await disclosure.locator('summary').click();
                await ui.keyboard.press('Escape');
            }
            // Browser zoom changes the effective CSS viewport. CSS `zoom:2`
            // alone does not trigger media queries and is not a faithful test.
            const zoomContext=await browser.newContext({viewport:{width:720,height:500},deviceScaleFactor:2,locale:'it-IT',storageState:await context.storageState(),reducedMotion:'reduce'});
            zoomContext.setDefaultTimeout(12000);
            await zoomContext.route('**/*',async(route:any)=>{
                const url=route.request().url();
                if(url.startsWith(origin+'/')||url.startsWith('data:')||url.startsWith('blob:'))await route.continue();
                else {networkFailures.push({page:'zoom-context',url,error:'External browser request blocked'});await route.abort();}
            });
            try {
                const zoom=await zoomContext.newPage();observe(zoom,'rc6-zoom-reflow');
                await zoom.goto(`${origin}/control#project=${project.id}&conversation=${conversation.id}&run=${mission.id}&task=qa-task-127&view=control`,{waitUntil:'domcontentloaded'});
                await zoom.locator('#team-body .task-counts').filter({hasText:'128'}).waitFor({state:'attached'});
                if(await zoom.locator('#wb-toggle-team').getAttribute('aria-expanded')==='true')await zoom.keyboard.press('Escape');
                await layout(zoom,'rc6-team-zoom-200-reflow');
                for(const selector of ['#message-input','#model-picker','#send']) {
                    const box=await zoom.locator(selector).boundingBox();
                    assert.ok(box&&box.y>=0&&box.y+box.height<=500&&box.x>=0&&box.x+box.width<=720,`Zoom reflow hides a composer control: ${selector} ${JSON.stringify(box)}`);
                }
                await zoom.locator('#wb-toggle-team').click();await layout(zoom,'rc6-inspector-zoom-200-reflow');
                assert.equal(await zoom.evaluate(()=>innerWidth),720);assert.equal(await zoom.evaluate(()=>innerHeight),500);
            } finally {await zoomContext.close();}
            return {logicalTasks:128,maxMountedCards:24,lastTaskReachable:true,inspectorMailbox:true,themes:['dark','light'],widths:[320,480,1440],zoomReflowEmulation:{scale:2,cssViewport:{width:720,height:500},nativeBrowserZoom:false}};
        } finally {await ui.close();}
    });
    await check('shared-home-settings-and-panels-with-delayed-bootstrap', async () => {
        const appearanceButtons: unknown[] = [];
        const originalTeam=application!.config.workspaceTeamUserIds;
        application!.config.workspaceTeamUserIds=[user.id];
        const web = await context.newPage(), editor = await context.newPage();
        observe(web, 'parity-web'); observe(editor, 'parity-editor-rpc');
        const sizes = { width: 480, height: 900 };
        const compare = (page: any, selector: string) => page.locator(selector).evaluateAll((controls: HTMLElement[]) => controls.map(control => ({
            text: control.textContent?.trim(), label: control.getAttribute('aria-label'),
            title: control.getAttribute('title'), icon: control.querySelector('svg')?.innerHTML,
        })));
        try {
            await editor.addInitScript(() => {
                (window as any).acquireVsCodeApi = () => ({ getState: () => ({ language: 'it' }), setState() {}, async postMessage(message: any) {
                    if (message.type === 'openIdeSurface') {
                        ((window as any).requestedIdeSurfaces ??= []).push(message.surface);
                        window.postMessage({type:'api.result',id:message.id,ok:true},'*');
                        return;
                    }
                    if (message.type !== 'api') return;
                    const response = await fetch(message.path, { method: message.method, headers: { 'Content-Type': 'application/json' },
                        ...(message.body === undefined ? {} : { body: JSON.stringify(message.body) }) });
                    window.postMessage({ type: 'api.result', id: message.id, ok: response.ok, status: response.status, data: await response.json() }, '*');
                } });
            });
            for (const [label, surface] of [['web', web], ['editor-rpc', editor]] as const) {
                await surface.setViewportSize(sizes);
                let release!: () => void;
                const gate = new Promise<void>(resolve => { release = resolve; });
                const matcher = '**/api/bootstrap*';
                await surface.route(matcher, async (route: any) => { await gate; await route.continue(); });
                try {
                    const bootstrap = surface.waitForRequest(matcher);
                    await surface.goto(`${origin}/control`, { waitUntil: 'domcontentloaded' });
                    await bootstrap;
                    assert.equal(await surface.locator('[data-boot]').isVisible(), true);
                    for (const selector of ['#shell', '#native-start', '#message-input']) assert.equal(await surface.locator(selector).isVisible(), false, `${label} ${selector}`);
                } finally { release(); await surface.unrouteAll({ behavior: 'wait' }); }
                await surface.locator('#app-settings').waitFor({ state: 'visible' });
                assert.deepEqual(await surface.locator('#wb-menubar > .wb-menu').evaluateAll((menus: HTMLElement[]) => menus.map(menu => menu.id)), ['wb-profile-menu']);
                const back = surface.locator('.topbar-context #view-back');
                assert.ok(await back.isDisabled());
                assert.ok(await back.evaluate((button:HTMLElement)=>button.nextElementSibling?.id === 'open-home'));
                await surface.locator(`#native-start [data-start-project="${project.id}"]`).click();
                if (surface === editor) {
                    await surface.locator('#wb-toggle-sidebar').click();
                    const explorer = surface.locator('#wb-mobile-activities [data-activity="explorer"]');
                    await explorer.click();
                    // An editor bridge alone is no proof that this project is on its machine.
                    await surface.locator('#page-view .wb-folder-view').waitFor({state:'attached'});
                    assert.equal(await explorer.getAttribute('aria-pressed'),'true');
                    assert.equal(await surface.locator('.wb-native-explorer').count(),0);
                    assert.deepEqual(await surface.evaluate(()=>(window as any).requestedIdeSurfaces ?? []),[]);
                    if (await surface.locator('#shell.sidebar-open').count()) await surface.locator('#wb-toggle-sidebar').click();
                    for (const width of [320,1280]) {
                        await surface.setViewportSize({width,height:900});
                        await layout(surface,`embedded-explorer-unverified-${width}`);
                    }
                    await surface.setViewportSize(sizes);
                    await back.press('Enter');
                }
                await surface.locator('#app-settings').click();
                await back.press('Enter');
                assert.equal(await surface.locator('#native-start-title').innerText(),'Scegli una conversazione');
                await back.press('Enter');
                assert.equal(await surface.locator('#native-start-title').innerText(),'Server e progetti');
                assert.equal(await surface.locator('#home-new-project').count(),0);
                assert.equal(await surface.locator('#native-start .server-group-create').first().innerText(),'Nuovo progetto');
                assert.ok(await back.isDisabled());
                assert.equal(await surface.locator('[data-boot]').isVisible(), false);
                assert.equal(await surface.title(), 'YED1Z · Control Room');
                assert.equal(await surface.locator('.wb-product-name').textContent(), 'YED1Z');
                const logoPath = await surface.locator('.wb-mark .product-logo').evaluate(async (mark: HTMLElement) => {
                    const source = /^url\("(.+)"\)$/.exec(getComputedStyle(mark).backgroundImage)?.[1];
                    if (!source) throw new Error('Logo background unavailable');
                    const image = new Image();
                    image.src = source;
                    await image.decode();
                    return new URL(image.src).pathname;
                });
                assert.equal(logoPath, '/assets/logo.png');
                assert.equal(await surface.locator('#wb-toggle-sidebar').getAttribute('aria-expanded'), 'false');
                assert.equal(await surface.locator('#wb-toggle-team').getAttribute('aria-expanded'), 'false');
                for (const id of ['explorer', 'git']) {
                    const activity = surface.locator(`#wb-activitybar [data-activity="${id}"]`);
                    assert.ok(await activity.isDisabled());
                    assert.equal(await activity.getAttribute('title'), 'Apri prima un progetto');
                    assert.equal(await activity.evaluate((node: HTMLElement) => getComputedStyle(node).cursor), 'not-allowed');
                }
                assert.equal(await surface.locator('#wb-activitybar [data-activity="remote"], #wb-mobile-activities [data-activity="remote"]').count(), 0);
                assert.equal(await surface.locator('#native-start .control-home-identity, #home-settings').count(), 0);
                assert.equal(await surface.locator('#app-settings').count(), 1);
                const serverAction = surface.locator('#native-start .server-group-create').first();
                const chosenMachine = await serverAction.locator('xpath=ancestor::section[1]').getAttribute('data-machine-key');
                await serverAction.click();
                const creation = surface.locator('.project-create-dialog');
                const save = creation.getByRole('button', { name: 'Crea progetto', exact: true });
                const serverSelect=creation.getByLabel('Server',{exact:true});
                assert.equal(await serverSelect.inputValue(),chosenMachine);
                assert.ok(await serverSelect.isDisabled());
                assert.ok((await creation.locator('.server-root-path').textContent())?.startsWith('/'));
                assert.equal(await creation.getByLabel('Nome del progetto',{exact:true}).isVisible(),true);
                assert.equal(await creation.getByLabel('Visibilità',{exact:true}).inputValue(),'private');
                assert.equal(await creation.locator('input[placeholder*="percorso" i]').count(),0);
                await layout(surface, `project-create-${label}`);
                await surface.setViewportSize({ width: sizes.width, height: 410 });
                await save.scrollIntoViewIfNeeded();
                const reachable=await save.evaluate((button:HTMLElement)=>{
                    const box=button.getBoundingClientRect();
                    return box.bottom<=innerHeight && button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
                });
                assert.ok(reachable,'the new project action is reachable at reduced height');
                await surface.keyboard.press('Escape');
                await creation.waitFor({ state: 'hidden' });
                await surface.setViewportSize(sizes);
                await layout(surface, `parity-home-${label}`);
            }
            const home = '#native-start button';
            const homeControls = await compare(web, home);
            assert.ok(homeControls.length > 0);
            assert.deepEqual(await compare(editor, home), homeControls);
            const settings = '#page-view .settings-group';
            for (const [label, surface] of [['web', web], ['editor-rpc', editor]] as const) {
                await surface.locator('#app-settings').press('Enter');
                await surface.locator(settings).first().waitFor({ state: 'visible' });
                assert.equal(await surface.locator(`${settings}[open]`).count(), 0);
                const summary = surface.locator(`${settings} > summary`).first();
                await summary.press('Enter');
                assert.equal(await surface.locator(`${settings}[open]`).count(), 1);
                const language = surface.locator('#settings-language');
                const select = await language.boundingBox();
                const appearance = await surface.locator('#settings-general .button').boundingBox();
                assert.ok(select && appearance && Math.abs(select.y - appearance.y) <= 1 &&
                    Math.abs(select.height - appearance.height) <= 1, 'language and appearance controls share a baseline');
                assert.ok(await language.evaluate((element: HTMLSelectElement) => {
                    const style = getComputedStyle(element);
                    const textHeight = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
                    return textHeight >= 1.3 * parseFloat(style.fontSize);
                }), 'native language select leaves room to render the full text');
                await surface.locator('#appearance-settings').press('Enter');
                const dialog = surface.locator('.appearance-dialog');
                const sash = surface.locator('#wb-sidebar-sash');
                // The reset action is available without opening the drawer.
                await sash.dispatchEvent('keydown', {key:'Home'});
                await sash.dispatchEvent('keydown', {key:'ArrowRight'});
                assert.equal(await sash.getAttribute('aria-valuenow'),'276');
                for (const width of [280, 320, 390, 1366, sizes.width]) {
                    await surface.setViewportSize({width, height:sizes.height});
                    await layout(surface, `appearance-${label}-${width}`);
                    appearanceButtons.push({label, width, ...await checkDialogButtons(dialog,'#appearance-motion')});
                }
                await dialog.getByRole('button',{name:'Ripristina disposizione',exact:true}).press('Enter');
                assert.equal(await sash.getAttribute('aria-valuenow'),'260');
                assert.equal(await dialog.getByRole('status').innerText(),'Disposizione ripristinata.');
                assert.ok(await dialog.evaluate((popup: HTMLElement) => {
                    const header = popup.querySelector('.dialog-header')!;
                    const body = popup.querySelector('.dialog-body')!;
                    const controls = [...popup.querySelectorAll('select, button[type=submit]')];
                    const closeEnough = (a: number, b: number) => Math.abs(a - b) <= 1;
                    const headerStyle = getComputedStyle(header), bodyStyle = getComputedStyle(body);
                    return closeEnough(parseFloat(headerStyle.paddingLeft), parseFloat(bodyStyle.paddingLeft)) &&
                        closeEnough(parseFloat(headerStyle.paddingRight), parseFloat(bodyStyle.paddingRight)) &&
                        controls.length === 3 && controls.every(element => closeEnough(
                            element.getBoundingClientRect().height, controls[0].getBoundingClientRect().height));
                }), 'appearance aligns the header, selectors and action');
                const theme = dialog.locator('#appearance-theme');
                assert.ok(await theme.evaluate((select: HTMLSelectElement) => {
                    if (!CSS.supports('appearance', 'base-select') || !CSS.supports('selector(select::picker(select))')) return true;
                    return getComputedStyle(select).appearance === 'base-select' && getComputedStyle(select).alignItems === 'center';
                }), 'customizable popup uses the same centered select surface');
                await surface.keyboard.press('Escape');
                await dialog.waitFor({state: 'detached'});
                await summary.press('Enter');
                assert.equal(await surface.locator(`${settings}[open]`).count(), 0);
                await layout(surface, `parity-settings-${label}`);
            }
            const sharedSettings = `${settings}:not(#settings-editor)`;
            const controls = `${sharedSettings} summary, ${sharedSettings} button`;
            assert.deepEqual(await compare(editor, controls), await compare(web, controls));
            assert.equal(await web.locator('#settings-editor').count(), 0);
            assert.equal(await editor.locator('#settings-editor button').count(), 1);
            return { delayedBootstrap: true, appearanceButtons, homeControls: homeControls.length, settingsControls: await web.locator(controls).count(), hostTransport: 'Web HTTP and VS Code RPC fixture' };
        } finally { application!.config.workspaceTeamUserIds=originalTeam; await Promise.all([web.close(), editor.close()]); }
    });
    await check('shared-workbench-keeps-composer-visible-with-long-editor-path', async () => {
        const compact = await context.newPage(); observe(compact, 'compact-native-rpc');
        const nativeConversation={...conversation,id:'qa-native-project-actions',projectId:sshProject.id,title:'Native project actions and long conversation title'};application!.store.put('conversation',nativeConversation);
        const editorPath = '/home/developer/long-editor-folder/remote-workspaces/shared-project/checkout/feature-branch';
        await compact.addInitScript(({ endpoint, folder }: { endpoint:string;folder:string }) => {
            (window as any).acquireVsCodeApi = () => ({
                getState: () => ({ language: 'it' }), setState: () => {},
                async postMessage(message: any) {
                    if (message.type === 'host-context') {
                        window.postMessage({type:'host-context',endpoint,host:'fixture-editor',machine:'fixture-editor-machine',workspace:folder,scope:'editor',folders:[{name:'Shared project',path:folder,scheme:'file'}]}, '*');
                    } else if (message.type === 'subscribe') window.postMessage({type:'connection',connected:true}, '*');
                    else if (message.type === 'api') {
                        const response = await fetch(message.path, { method:message.method, credentials:'same-origin', headers:{'Content-Type':'application/json'}, ...(message.body === undefined ? {} : {body:JSON.stringify(message.body)}) });
                        const data = await response.json();
                        // Deliberately exercise the no-model notice as well as long editor metadata.
                        // This is an RPC fixture, not a claim about an installed extension host.
                        if (message.path.startsWith('/api/bootstrap') && response.ok) { data.models=[]; data.accounts=[]; data.providers=[]; data.workbenchFeatures={...data.workbenchFeatures,projectDevelopers:true}; }
                        window.postMessage({type:'api.result',id:message.id,ok:response.ok,status:response.status,data}, '*');
                    }
                }
            });
        }, { endpoint:origin, folder:editorPath });
        const sizes: unknown[] = [];
        try {
            await compact.goto(`${origin}/control#project=${sshProject.id}&conversation=${nativeConversation.id}&view=control`, {waitUntil:'domcontentloaded'});
            await compact.setViewportSize({width:300,height:340});
            assert.ok(await compact.locator('#wb-toggle-team').isHidden());
            assert.ok(await compact.locator('#agent-drawer').isHidden());
            const path = compact.locator('#wb-statusbar .wb-path-status');
            assert.equal(await path.getAttribute('title'),'/projects/team/Eliza/nested-checkout');
            assert.match(await path.innerText(), /^Cartella salvata\b/u);
            await checkWorkspaceContext(compact, 'editor', sshProject.name, 'Editor locale', editorPath);
            const scope = compact.locator('#workspace-scope');
            await compact.locator('#chat-options').press('Enter');
            const editorChoice = scope.getByRole('button', {name:'Editor VS Code',exact:true});
            const savedChoice = scope.getByRole('button', {name:'Cartella salvata',exact:true});
            assert.equal(await editorChoice.getAttribute('aria-pressed'), 'true');
            await savedChoice.click();
            assert.equal(await savedChoice.getAttribute('aria-pressed'), 'true');
            await compact.mouse.move(1, 1);
            await editorChoice.focus();
            const fills = await scope.getByRole('button').evaluateAll((buttons: HTMLElement[]) => buttons.map(button => getComputedStyle(button).backgroundColor));
            assert.notEqual(fills[0], fills[1], 'The current destination remains distinct after the button focus changes');
            await checkWorkspaceContext(compact, 'ssh', sshProject.name, 'Server SSH', '/projects/team/Eliza/nested-checkout');
            await editorChoice.click();
            await compact.keyboard.press('Escape');
            await scope.waitFor({state:'detached'});
            await compact.evaluate(({ endpoint, path }: { endpoint:string;path:string }) => {
                window.postMessage({type:'host-context',endpoint,host:'fixture-editor',machine:'fixture-editor-machine',scope:'editor',
                    remoteName:'ssh-remote',folders:[{name:'Shared project',path,scheme:'vscode-remote'}]}, '*');
            }, { endpoint:origin, path:editorPath });
            await compact.locator('#workspace-context-destination').filter({hasText:'Editor remoto'}).waitFor({state:'attached'});
            await checkWorkspaceContext(compact, 'editor', sshProject.name, 'Editor remoto', editorPath);
            assert.ok(await compact.locator('#folder-options-trigger').isHidden());
            await compact.locator('#view-back').click();
            await compact.locator('#folder-options-trigger').click();
            await compact.locator('#folder-options-panel [data-view="workspace"]').click();
            const editor = compact.locator('.editor-workspace-section');
            await editor.locator('summary').click();
            assert.ok((await editor.innerText()).includes(editorPath));
            assert.ok((await compact.locator('.workspace-execution').innerText()).includes('/projects/team/Eliza/nested-checkout'));
            await compact.locator('#view-back').click();
            await compact.locator(`#home-history [data-conversation-id="${nativeConversation.id}"]`).click();
            await compact.locator('#composer-next').waitFor();
            for (const [width,height] of [[280,600],[300,900],[300,600],[300,500],[300,450],[480,600],[480,450],[1440,900]]) {
                await compact.setViewportSize({width,height}); await settled(compact);
                await layout(compact,`workbench-native-rpc-${width}-${height}`);
                for (const selector of ['#wb-toggle-sidebar','#wb-toggle-team']) assert.equal(await compact.locator(selector).getAttribute('aria-expanded'),'false');
                for (const selector of ['.wb-mark .product-logo', '.wb-product-name', '#message-input', '#send']) {
                    const box=await compact.locator(selector).boundingBox();
                    assert.ok(box && box.y>=0 && box.y+box.height<=height+1 && box.x>=0 && box.x+box.width<=width, `Narrow editor hides ${selector}: ${JSON.stringify({width,height,box})}`);
                }
                const composerClip = await compact.locator('#send').evaluate((button: HTMLElement) => {
                    const send = button.getBoundingClientRect();
                    const conversation = button.closest('.conversation')!.getBoundingClientRect();
                    const content = button.closest('#content')!.getBoundingClientRect();
                    const footer = document.querySelector('#wb-statusbar')!.getBoundingClientRect();
                    return { sendTop:send.top, sendBottom:send.bottom, visibleTop:Math.max(conversation.top, content.top),
                        visibleBottom:Math.min(conversation.bottom, content.bottom, footer.top) };
                });
                assert.ok(composerClip.sendTop >= composerClip.visibleTop - 1 &&
                    composerClip.sendBottom <= composerClip.visibleBottom + 1,
                    `Editor clips send: ${JSON.stringify({width,height,...composerClip})}`);
                assert.ok(await compact.locator('.wb-product-name').evaluate((name: HTMLElement) => name.scrollWidth <= name.clientWidth + 1), 'YED1Z wordmark is clipped');
                assert.equal(await compact.locator('.conversation .execution-context, .conversation #activity-strip').count(),0);
                await checkChatSettingsControl(compact.locator('#chat-options'));
                await checkWorkspaceContext(compact, 'editor', sshProject.name, 'Editor remoto', editorPath);
                sizes.push({width,height,drawerClosed:true,composerAndSendVisible:true});
            }
            return {surface:'Chromium with native RPC fixture over real HTTP',sizes,nativeExtensionHost:false,styleOverrides:false,modelCalls};
        } finally {await compact.close();}
    });
    await check('workspace-logout-clears-private-server-and-directory',async()=>{
        const ui=await context.newPage();observe(ui,'workspace-logout');
        try{
            await ui.setViewportSize({width:480,height:900});
            await ui.goto(`${origin}/control#project=${sshProject.id}&view=control`,{waitUntil:'domcontentloaded'});
            await ui.waitForFunction((projectId:string)=>document.querySelector<HTMLButtonElement>('#project-select')?.dataset.projectId===projectId,sshProject.id);
            const path = ui.locator('#wb-statusbar .wb-path-status');
            assert.equal(await path.getAttribute('title'),'/projects/team/Eliza/nested-checkout');
            await checkWorkspaceContext(ui, 'ssh', sshProject.name, 'Server SSH', '/projects/team/Eliza/nested-checkout');
            if (await ui.locator('#folder-options-trigger').isHidden()) await ui.locator('#view-back').click();
            const details = await openRecordDetails(ui, ui.locator('.control-home-location'));
            assert.equal((await readRecordDetails(details)).Percorso, '/projects/team/Eliza/nested-checkout');
            await ui.keyboard.press('Escape');
            await details.waitFor({state:'hidden'});
            await ui.locator('#folder-options-trigger').click();
            await ui.locator('#folder-options-panel [data-view="workspace"]').click();
            await ui.locator('.workspace-execution').waitFor();
            const profile=ui.locator('#wb-profile-menu');
            await profile.locator('summary').click();
            const loggedOut=ui.waitForResponse((response:any)=>response.url().endsWith('/api/logout')&&response.request().method()==='POST');
            await profile.getByRole('menuitem',{name:'Esci'}).click();assert.equal((await loggedOut).status(),200);
            await ui.locator('.login-dialog').waitFor({state:'visible'});
            assert.equal(await profile.count(),0);
            assert.equal(await ui.locator('#workspace-context').isVisible(), false);
            const cleared=await ui.evaluate(()=>{
                const info = document.querySelector<HTMLButtonElement>('#working-folder-info')!;
                return {statusPathRemoved:!document.querySelector('#wb-statusbar .wb-path-status'),detailsRemoved:!document.querySelector('.record-details-dialog'),
                    infoHidden:info.hidden,infoLabel:info.getAttribute('aria-label'),manageHidden:document.querySelector<HTMLElement>('#manage-workspace')!.hidden,
                    privateMetadataInDom:['/projects/team/Eliza/nested-checkout','team/Eliza/nested-checkout','unused-fixture'].filter(value=>document.body.outerHTML.includes(value))};
            });
            assert.deepEqual(cleared,{statusPathRemoved:true,detailsRemoved:true,infoHidden:true,infoLabel:null,manageHidden:true,privateMetadataInDom:[]});
            await layout(ui,'workspace-logout-480');
            return {width:480,logoutHttpStatus:200,loginVisible:true,privateMetadataCleared:true,executionCacheCleared:true,modelCalls};
        }finally{await ui.close();}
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
        assets, modelCalls, checks, layouts, clientErrors, networkFailures, expectedOfflineFixture, ...(fatal ? { fatal } : {}),
        limitations: ['320/480px are browser viewport checks, not a native VS Code host session.', 'OAuth completion, external providers, physical GPUs, production deployment and real collaboration accounts were not exercised.', 'Screenshots are synthetic fixture evidence; packaging lists selected captures.', 'Visual smoke checks do not certify accessibility conformance or every user workflow.'] };
    await mkdir(path.dirname(reportFile), { recursive: true });
    await writeFile(reportFile, JSON.stringify(report, null, 2) + '\n');
    process.stdout.write(JSON.stringify({ ok: report.ok, passed: checks.filter(item => item.ok).length, total: checks.length, clientErrors, networkFailures, fatal, report: reportFile }) + '\n');
    if (!report.ok) process.exitCode = 1;
}
