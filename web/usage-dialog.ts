import type { ViewControls } from './ui/controls.ts';

interface UsageRow {
  account?: string | null;
  route?: string | null;
  requests: number;
  measuredRequests: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  coveredTurns?: number;
  measuredCalls?: number;
  totalCalls?: number;
}

export interface UsageReport {
  actorId?: string;
  generatedAt?: string;
  gateway: UsageRow[];
  conversationTurns: UsageRow[];
  missionCalls?: UsageRow[];
  connectionChecks?: UsageRow[];
  legacy: Array<{ importedAt: string; source: string; totals: unknown; days: unknown }>;
}

interface UsageControls extends ViewControls {
  table(headers: string[], rows: string[][]): HTMLElement;
  accountLabel(id: string): string | undefined;
  routeLabel(id: string): string | undefined;
}

function callCoverage(row: UsageRow, ui: UsageControls) {
  if (!row.coveredTurns || !row.totalCalls || row.measuredCalls === undefined) return '—';
  const ratio = ui.formatNumber(row.measuredCalls) + '/' + ui.formatNumber(row.totalCalls);
  if (row.coveredTurns === row.requests) return ratio;
  return ui.t`${ratio} su ${ui.formatNumber(row.coveredTurns)}/${ui.formatNumber(row.requests)} turni`;
}

/** Preserve table semantics and supply visible, localized labels for narrow rows. */
function usageTable(ui: UsageControls, title: string, headers: string[], rows: string[][]) {
  const wrapper = ui.table(headers, rows);
  wrapper.setAttribute('aria-label', title);
  const table = wrapper.querySelector('table')!;
  table.setAttribute('role', 'table');
  for (const section of [table.tHead!, table.tBodies[0]]) {
    section.setAttribute('role', 'rowgroup');
    for (const row of section.rows) {
      row.setAttribute('role', 'row');
      for (const cell of row.cells) {
        cell.setAttribute('role', cell.tagName === 'TH' ? 'columnheader' : 'cell');
        if (cell.tagName === 'TH') cell.scope = 'col';
        else if (cell.colSpan === 1) cell.dataset.label = headers[cell.cellIndex];
      }
    }
  }
  return wrapper;
}

export function renderUsage(content: HTMLElement, report: UsageReport, ui: UsageControls) {
  const next = ui.document.createDocumentFragment();
  const { t, el, value } = ui;
  next.append(el('p', 'fine-print', t('Sono inclusi solo i token comunicati. — indica un dato non disponibile.')));
  for (const [title, rows, turns] of [
    ['Gateway API', report.gateway, false],
    [t('Conversazioni'), report.conversationTurns, true],
    [t('Chiamate degli agenti nelle missioni'), report.missionCalls ?? [], false],
    [t('Prove dei collegamenti'), report.connectionChecks ?? [], false],
  ] as const) {
    next.append(el('h3', '', title));
    if (turns && rows.length) next.append(el('p', 'fine-print', t('Un turno può includere più chiamate. Il rapporto indica quante hanno comunicato i token sul totale.')));
    const counts = turns ? [t('Turni'), t('Turni con input misurato'), t('Chiamate misurate')] : [t('Richieste'), t('Input misurati')];
    next.append(usageTable(ui, title, ['Account', t('Modello'), ...counts, t('Input token'), t('Output token')], rows.map(row => [
      row.account ? ui.accountLabel(row.account) ?? row.account : '—',
      row.route ? ui.routeLabel(row.route) ?? row.route : '—',
      value(row.requests), value(row.measuredRequests), ...(turns ? [callCoverage(row, ui)] : []),
      value(row.inputTokens), value(row.outputTokens),
    ])));
  }
  const previous = content.querySelectorAll<HTMLDetailsElement>('.usage-import');
  for (const legacy of report.legacy) {
    const details = el('details', 'advanced usage-import');
    const title = t`Storico importato · ${ui.dateTime(legacy.importedAt)}`;
    details.dataset.importedAt = legacy.importedAt;
    details.open = Array.from(previous).some(old => old.open && old.dataset.importedAt === legacy.importedAt);
    details.append(el('summary', '', title), el('p', 'fine-print', legacy.source));
    const totals = legacy.totals && typeof legacy.totals === 'object' ? Object.entries(legacy.totals).filter(([,amount]) => typeof amount === 'number') : [];
    details.append(usageTable(ui, title, [t('Misura nell’archivio'), t('Valore')], totals.map(([key, amount]) => [key.replaceAll('_', ' '), value(amount)])));
    if (legacy.days && typeof legacy.days === 'object') details.append(el('p', 'fine-print', t`${Object.keys(legacy.days).length} giorni registrati`));
    next.append(details);
  }
  content.replaceChildren(next);
}
