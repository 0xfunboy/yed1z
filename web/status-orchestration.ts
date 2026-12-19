import type { Bootstrap, Run } from '../src/contracts.ts';
import { inferenceOrigin } from './catalog-source.ts';

/** Use coordinator evidence only. A model change does not mean every token
 * of a turn belonged to its final model. */
export function turnOrchestration(doc:Document,english:boolean,run:Run,catalog:Bootstrap) {
  const t = (it:string,en:string) => english ? en : it;
  const count = new Intl.NumberFormat(english?'en':'it');
  const panel = doc.createElement('section'); panel.className = 'turn-orchestration';
  const byId = new Map(catalog.models.map(route=>[route.id,route]));
  const providers = new Map(catalog.providers.map(provider=>[provider.id,provider]));
  const header = doc.createElement('strong');
  header.textContent = [
    run.mode==='mission' ? t('Squadra','Team') : t('Chat','Chat'),
    run.routing?.intentRouting ? t('Scelta automatica','Automatic choice') : undefined,
    run.routing?.intelligent?.saveQuota ? t('Risparmio quote','Quota protection') : undefined
  ].filter(Boolean).join(' · ');
  panel.append(header);
  for (const task of run.tasks) {
    const row = doc.createElement('div');
    const title = doc.createElement('strong');
    const selected = byId.get(task.routeId);
    const provider = selected && providers.get(selected.providerId);
    const source = task.inference?.origin ?? (provider && inferenceOrigin(provider));
    const label = task.inference?.modelLabel ?? selected?.label;
    title.textContent = [
      label ?? t('Modello da assegnare','Awaiting assignment'),
      source === 'local' ? t('Locale','Local') : source === 'cloud' ? 'Cloud' : undefined,
      ({running:t('In corso','Running'), queued:t('In coda','Queued'), blocked:t('In attesa','Waiting'),
        cancelled:t('Annullato','Cancelled'), failed:t('Fallito','Failed'), succeeded:t('Completato','Completed')})[task.status]
    ].filter(Boolean).join(' · ');
    row.append(title);
    const info = doc.createElement('small');
    const step = task.timeline?.findLast(item => item.reason && (item.model || item.previous));
    info.textContent = [task.label,step?.reason ?? task.routing?.reason,
      task.routing?.waitMs ? count.format(Math.round(task.routing.waitMs/1000)) + t(' s di attesa',' s wait') : undefined
    ].filter(Boolean).join(' · ');
    if (info.textContent) row.append(info);
    panel.append(row);
  }
  const metrics = doc.createElement('small');
  metrics.textContent = [
    t('Chiamate al modello','Model calls')+' · '+count.format(run.budget.callsUsed),
    t('Token in uscita','Output tokens')+' · '+count.format(run.budget.outputTokensUsed)
  ].join('   /   ');
  panel.append(metrics);
  return panel;
}
