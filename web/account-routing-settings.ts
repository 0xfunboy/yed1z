import type { Account, AccountRoutingPolicy, Bootstrap, ModelRoute, Provider } from '../src/contracts.ts';
import { providerModelIdentity, modelPresentation } from '../src/model-identity.ts';
import { observedQuotaReservePercent, quotaWindowLabel, routeQuotaSignal, usesSubscriptionQuota } from '../src/account-routing-policy.ts';
import { modelDirectory, sectionModelLabel } from './catalog-source.ts';
import type { ClientApi } from './api.ts';
import { canEditInferenceAccount } from './connections.ts';
import { prepareSelectLabel } from './ui/select.ts';

export function renderAccountRoutingSettings(container: HTMLElement, api: ClientApi, state: () => Bootstrap, refresh: () => Promise<void>, language: 'it'|'en') {
    const doc = container.ownerDocument;
    const t = (it: string,en: string) => language === 'it' ? it : en;
    const date = (iso: string) => new Date(iso).toLocaleString(language);
    const dateInput = (iso: string) => {
        const d = new Date(iso);
        return new Date(d.getTime() - d.getTimezoneOffset()*60_000).toISOString().slice(0,19);
    };
    function el<K extends keyof HTMLElementTagNameMap>(tag: K, klass = '', text = '') {
        const node = doc.createElement(tag); if (klass) node.className = klass; if (text) node.textContent = text; return node;
    }
    function button(label: string, action: () => void) {
        const btn = el('button','button small',label); btn.type = 'button'; btn.addEventListener('click',action); return btn;
    }
    function field(label: string, control: HTMLElement) { const item = el('label','field'); item.append(el('span','field-label',label),control); return item; }
    function input(type: string,value: string,min: number,max: number) {
        const node=el('input','input'); node.type=type; node.value=value; node.min=String(min); node.max=String(max); return node;
    }
    function quotaAmount(n: number, unit?: 'percent'|'requests'|'tokens') {
        return n.toLocaleString(language) + (unit === 'percent' ? '%' : unit === 'requests' ? t(' richieste',' requests') : ' token');
    }
    const select = el('select');
    prepareSelectLabel(select);
    select.id='quota-policy-model';
    const list = el('section','account-policy-routes');
    const feedback = el('p','fine-print'); feedback.setAttribute('role','status');
    const modelLabel = field(t('Modello','Model'),select);
    const intro=el('p','fine-print',t('Per Codex, Claude e Antigravity contano le quote comunicate dalle CLI ufficiali. A parità di quota, Auto preferisce la priorità più alta.',
        'Codex, Claude and Antigravity use the quotas reported by their official CLIs. When quotas match, Auto prefers higher priority.'));
    const saved = new Map<string, AccountRoutingPolicy>();
    function availableModels() {
        const data = state();
        return data.models.filter(route => !route.archived && data.accounts.some(account => account.id === route.accountId)).flatMap(route => {
            const provider = data.providers.find(item => item.id === route.providerId);
            if (!provider) return [];
            const latest = saved.get(route.id);
            if (latest && latest.revision > (route.accountRouting?.revision ?? 0)) route = {...route, accountRouting:latest};
            const label = modelPresentation(route,provider).label;
            return [{route,provider,key:providerModelIdentity(route,provider,data.resourceGroups),label}];
        });
    }
    function edit(route: ModelRoute, account: Account, provider: Provider, card: HTMLElement) {
        const policy = route.accountRouting;
        const subscription = usesSubscriptionQuota(provider);
        const form = el('form','account-policy-editor');
        const priority = input('number',String(policy?.priority ?? 50),0,100); priority.required=true;
        const reserve = input('number',String(observedQuotaReservePercent(route, provider)),0,99); reserve.required=true;
        const remaining = input('number',policy?.estimate ? String(policy.estimate.remainingPercent) : '',0,100);
        remaining.step='any'; remaining.placeholder=t('Nessuna stima','No estimate');
        const until = el('input'); until.type='datetime-local'; until.step='1';
        const existingUntil=policy?.estimate ? dateInput(policy.estimate.validUntil) : '';
        until.value=existingUntil;
        const syncDate = () => {
            until.required = !!remaining.value; until.disabled = !until.required;
            if (until.required && !until.value) until.value=dateInput(new Date(Date.now()+3_600_000).toISOString());
        };
        remaining.addEventListener('input',syncDate); syncDate();
        form.append(field(t('Priorità (0–100)','Priority (0–100)'),priority),
            field(t('Riserva minima (%)','Minimum reserve (%)'),reserve),
            el('p','fine-print',t('Le nuove richieste si fermano quando la quota disponibile raggiunge la riserva.', 'New requests pause when the available quota reaches the reserve.')));
        if (!subscription) form.append(field(t('Stima manuale residua (%)','Manual estimate remaining (%)'),remaining),
            field(t('Valida fino a (ora locale)','Valid until (local time)'),until));
        const controls=el('div','row'); const save=el('button','button primary',t('Salva regola','Save rule')); save.type='submit';
        controls.append(save,button(t('Annulla','Cancel'),()=>{render(); focusEdit(route.id);}));
        const error=el('p','form-error'); error.setAttribute('role','alert');
        form.append(controls,error);
        card.append(form);
        priority.focus();
        form.addEventListener('submit',async event=>{
            event.preventDefault();
            if(save.disabled || !form.reportValidity()) return;
            save.disabled=true;error.replaceChildren(); feedback.textContent='';
            try {
                const estimate = subscription ? policy?.estimate ?? null : remaining.value
                    ? {remainingPercent:Number(remaining.value),validUntil:existingUntil && existingUntil===until.value ? policy!.estimate!.validUntil : new Date(until.value).toISOString()} : null;
                const updated = await api.request<AccountRoutingPolicy>('PATCH','/api/models/'+encodeURIComponent(route.id)+'/account-routing',{
                    priority:Number(priority.value),reservePercent:Number(reserve.value),estimate,expectedRevision:policy?.revision ?? 0
                });
                saved.set(route.id, updated);
                await refresh(); if(!container.isConnected) return;
                feedback.textContent=t('Regola salvata per ','Saved rule for ')+account.label+' · '+route.label;
                render();focusEdit(route.id);
            } catch(e) {
                if(!container.isConnected) return;
                const code=(e as {code?:string}).code;
                if(code==='POLICY_CONFLICT'){
                    error.append(t('Un’altra finestra ha aggiornato la regola. ','Another window updated this rule. '),button(t('Carica regola corrente','Load current rule'),async()=>{
                        try {await refresh(); if(container.isConnected){render();focusEdit(route.id);}} catch {error.textContent=t('Aggiornamento non riuscito. Riapri Quote e priorità.','Refresh failed. Reopen Quotas and priorities.');}
                    }));
                } else error.textContent=e instanceof Error?e.message:t('Salvataggio non riuscito.','Save failed.');
            } finally {save.disabled=false;}
        });
    }
    function focusEdit(id: string) {
        Array.from(list.querySelectorAll<HTMLButtonElement>('[data-account-policy]')).find(b=>b.dataset.accountPolicy===id)?.focus();
    }
    function render() {
        list.replaceChildren();
        for(const {route,provider} of availableModels().filter(item=>item.key===select.value)) {
            const data=state(),account=data.accounts.find(a=>a.id===route.accountId)!;
            const card=el('article','account-policy-card'), policy=route.accountRouting;
            card.append(el('h3','',account.label+' · '+(provider?.label ?? route.providerId)));
            const reported=routeQuotaSignal(account,route,Date.now(),{provider}), quota=account.quota;
            const evidence=reported.source==='observed' ? reported.remaining!==undefined ? quotaAmount(reported.remaining,reported.unit) :
                t('In attesa del ripristino','Waiting for reset') : t('Sconosciuta o scaduta','Unknown or expired');
            const facts=el('dl','account-policy-facts');
            function fact(name:string,value:string){facts.append(el('dt','',name),el('dd','',value));}
            fact(t('Quota del provider','Provider quota'),evidence+(quota?.observedAt ? ' · '+date(quota.observedAt) : ''));
            for (const window of quota?.windows ?? []) {
                const reset = window.resetAt && Date.parse(window.resetAt) > Date.now() ? window.resetAt : undefined;
                const remaining = window.usedPercent === undefined || window.resetAt && !reset
                    ? t('Quota ignota','Unknown quota') : quotaAmount(100-window.usedPercent,'percent');
                fact(quotaWindowLabel(window,language),remaining+(reset ? t(' · reset ',' · resets ')+date(reset) : ''));
            }
            for (const counter of data.routeAvailability?.find(item => item.routeId === route.id)?.credit ?? []) {
                const units = counter.dimension === 'remainingRequests' ? t('Richieste','Requests')
                    : counter.dimension === 'remainingTokens' ? t('Token','Tokens') : t('Token del progetto','Project tokens');
                fact(units, t('Osservati ','Observed ') + counter.observed.toLocaleString(language)
                    + t(' · prenotati ',' · reserved ') + counter.reserved.toLocaleString(language)
                    + t(' · inviati ',' · dispatched ') + (counter.committed-counter.reserved).toLocaleString(language)
                    + t(' · disponibili ',' · available ') + counter.available.toLocaleString(language)
                    + ' · ' + date(counter.observedAt) + (counter.resetAt ? t(' · reset ',' · resets ') + date(counter.resetAt) : ''));
            }
            if (!usesSubscriptionQuota(provider)) fact(t('Stima manuale','Manual estimate'),policy?.estimate ? `${quotaAmount(policy.estimate.remainingPercent,'percent')} · ${Date.parse(policy.estimate.validUntil)>Date.now()?t('fino a ','until '):t('scaduta ','expired ')}${date(policy.estimate.validUntil)}` : t('Non impostata','Not set'));
            fact(t('Priorità · riserva','Priority · reserve'),(policy?.priority ?? 50)+' · '+observedQuotaReservePercent(route, provider)+'%');
            card.append(facts);
            if (canEditInferenceAccount(data, account, provider)) {
                const configure=button(t('Modifica regola','Edit rule'),()=>{
                    render();
                    const current=Array.from(list.querySelectorAll<HTMLButtonElement>('[data-account-policy]')).find(b=>b.dataset.accountPolicy===route.id);
                    if(current) {const parent=current.parentElement!;current.hidden=true;edit(route,account,provider,parent);}
                });
                configure.dataset.accountPolicy=route.id;card.append(configure);
            }
            list.append(card);
        }
    }
    const models = new Map(availableModels().map(item => [item.key, item]));
    const directory = modelDirectory(state(), language === 'en');
    for (const {section, items} of directory.group([...models.values()].sort((a,b) => a.label.localeCompare(b.label, language)), item => item.route)) {
        const group = el('optgroup'); group.label = [section.title, section.detail].filter(Boolean).join(' · ');
        for (const item of items) {
            const label = [sectionModelLabel(item.label, section), directory.connectionDetail(item.route)].filter(Boolean).join(' · ');
            const option = el('option', '', label); option.value = item.key; group.append(option);
        }
        select.append(group);
    }
    if (!models.size){container.append(el('p','fine-print',t('Per configurare una regola collega un account e verifica il suo catalogo.','To configure a rule, connect an account and check its catalog.')));return;}
    container.append(intro,modelLabel,feedback,list); select.addEventListener('change',()=>{feedback.textContent='';render();}); render(); select.focus();
}
