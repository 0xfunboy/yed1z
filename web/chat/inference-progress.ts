import { positionReading } from './collapse.ts';
import type { Run, RunEvent } from '../../src/contracts.ts';

interface Sample {
    phase: 'generating' | 'waiting' | 'queued' | 'previous';
    seconds: number;
    tokens?: number;
    limit?: number;
    position?: number;
}

const count = (value:unknown):value is number => typeof value === 'number' && Number.isSafeInteger(value) && value>=0;

function readSample(event:RunEvent):Sample|undefined {
    const data=event.data;
    if (!data) return;
    if (event.type==='route.queued' && count(data.waitedMs)) {
        const position=data.positionKnown!==false && count(data.position) && data.position>0 ? data.position : undefined;
        return {phase:data.waitingForPrevious===true?'previous':'queued',seconds:Math.floor(data.waitedMs/1000),position};
    }
    if (event.type!=='inference.progress' || event.id!==0 || !count(data.elapsedMs) ||
        (data.phase!=='waiting' && data.phase!=='generating')) return;
    const tokens=count(data.outputTokens) ? data.outputTokens : undefined;
    const limit=tokens!==undefined && count(data.maxOutputTokens) && data.maxOutputTokens>0 && data.maxOutputTokens>=tokens
        ? data.maxOutputTokens : undefined;
    return {phase:data.phase,seconds:Math.floor(data.elapsedMs/1000),tokens,limit};
}

function label(sample:Sample,en:boolean) {
    if (sample.phase==='previous') return en?'Waiting for the previous request to finish':'Attendo la fine della richiesta precedente';
    if (sample.phase==='queued') return sample.position ? (en?'Queue position ':'Posizione in coda ')+sample.position
        : en?'Waiting for a slot':'In attesa di uno slot';
    if (sample.phase==='waiting') return en?'Waiting for model output':'In attesa di dati dal modello';
    return en?'Generating':'Generazione in corso';
}

function measurements({seconds,tokens,limit}:Sample,en:boolean) {
    const duration=(seconds>=60?Math.floor(seconds/60)+' min ':'')+seconds%60+' s';
    if (tokens===undefined) return duration;
    const format=new Intl.NumberFormat(en?'en':'it');
    return duration+' · '+format.format(tokens)+(limit?' / '+format.format(limit):'')+(en && tokens!==1?' tokens':' token');
}

/** One ephemeral sample for the current chat disclosure.
 * Never add progress ticks to the task history or
 * re-render an open disclosure on every sample. */
export class LiveInference {
    private runId?:string;
    private taskId?:string;
    private article?:HTMLElement;
    private sample?:Sample;
    private expires?:ReturnType<typeof setTimeout>;

    bind(run?:Run,article?:HTMLElement) {
        const task=run?.tasks.at(-1);
        // A reconnect can cross an entire inference boundary. While a tool
        // owns the indicator, discard previous ticks and wait for fresh data.
        if (!run || !task || !article?.hasAttribute('data-turn-pending') || task.control==='paused' ||
            article.querySelector('.model-progress-state:not([data-inference])') ||
            run.operations?.some(op=>op.taskId===task.id && op.state==='awaiting_approval')) {
            this.clear();
            this.article=this.runId=this.taskId=undefined;
            return;
        }
        if (this.runId!==run.id || this.taskId!==task.id) this.clear();
        this.runId=run.id;
        this.taskId=task.id;
        if (article!==this.article) {
            this.article=article;
            if (this.sample) this.paint();
        }
    }

    receive(event:RunEvent) {
        // A truncated reconnect can end on a historical route.queued without
        // the matching admission. Wait for a fresh observation in that case.
        if (event.type==='state.changed' && event.data?.replayTruncated===true) return this.clear();
        if (!this.article || event.runId!==this.runId || (event.taskId && event.taskId!==this.taskId)) return;
        if (event.type==='inference.progress' || event.type==='route.queued') {
            if (event.taskId!==this.taskId) return;
            const sample=readSample(event);
            if (!sample) return;
            this.sample=sample;
            this.paint();
            clearTimeout(this.expires);
            this.expires=setTimeout(()=>this.clear(),15_000);
        } else if (this.sample && (event.type==='inference.started' || event.type==='inference.completed' ||
            event.type==='inference.idle_timeout' || event.type==='route.selected' || event.type==='route.handover' ||
            event.type==='task.attempt_finished' || event.type==='chat.resumed' || event.type==='run.updated')) this.clear();
    }

    clear() {
        clearTimeout(this.expires);
        if (!this.sample) return;
        this.sample=undefined;
        this.paint();
    }

    private paint() {
        if (!this.article) return;
        const en=this.article.ownerDocument.documentElement.lang==='en';
        const sample=this.sample;
        for (const host of this.article.querySelectorAll<HTMLElement>('.model-progress-state[data-inference]')) {
            const name=host.querySelector<HTMLElement>('.model-progress-label')!;
            const reading=host.querySelector<HTMLElement>('.model-progress-reading')!;
            const title=sample?label(sample,en):host.dataset.inference!;
            if (name.textContent!==title) name.textContent=title;
            reading.hidden=!sample;
            reading.textContent=sample?measurements(sample,en):'';
            if (sample) host.dataset.sample=sample.phase;
            else delete host.dataset.sample;
            positionReading(host);
        }
    }
}
