import { parseDiffLines } from '../../src/shared/diff-lines.ts';

/** Page large patches. Gutter selection supports keyboard and shift-click;
 * selecting code directly also selects its enclosing patch lines. */
export function diffView(document: Document, patch: string, ask?: (first:number,last:number)=>Promise<void>): HTMLElement {
    const en = document.documentElement.lang === 'en';
    const panel = document.createElement('section');
    panel.className = 'trace-diff';
    const viewport = document.createElement('div');
    viewport.className = 'trace-diff-scroll';
    viewport.tabIndex = 0; viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', en ? 'Unified diff, old and new line numbers' : 'Diff unificato, numeri di riga prima e dopo');
    const lines = patch.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const reader = parseDiffLines(lines);
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'button small subtle';
    const quote = document.createElement('button');
    quote.type='button'; quote.className='button small subtle'; quote.disabled=true; quote.hidden=true;
    quote.textContent=en?'Ask in chat':'Chiedi in chat';
    const description = document.createElement('small'); description.setAttribute('aria-live','polite');
    let index=0, anchor=-1, first=-1, last=-1, busy=false;
    function select(start:number,end:number):void {
        anchor=start; first=Math.min(start,end); last=Math.max(start,end);
        const count=last-first+1;
        quote.hidden=count>80;
        quote.disabled=busy || quote.hidden;
        description.textContent=count>80 ? (en?'Select up to 80 lines':'Seleziona fino a 80 righe')
            : (en?'Selected lines · ':'Righe selezionate · ')+count;
        for (const row of viewport.querySelectorAll<HTMLElement>('[data-diff-index]')) {
            const selected=Number(row.dataset.diffIndex)>=first && Number(row.dataset.diffIndex)<=last;
            row.classList.toggle('diff-selected',selected);
            row.querySelector('button')?.setAttribute('aria-pressed',String(selected));
        }
    }
    function page():void {
        const batch=document.createDocumentFragment(), end=Math.min(lines.length,index+350);
        for (;index<end;index++) {
            const {text,kind,old,next}=reader.next().value!;
            const row=document.createElement('div'); row.className='trace-line '+kind;
            const a=document.createElement('span'), b=document.createElement('span'), code=document.createElement('code');
            a.textContent=String(old??''); b.textContent=String(next??''); code.textContent=text;
            row.append(a,b,code);
            if (ask && (old!==undefined || next!==undefined)) {
                const at=index, gutter=next!==undefined?b:a;
                row.dataset.diffIndex=String(index);
                const button=document.createElement('button'); button.type='button';
                button.setAttribute('aria-label',(en?'Select line ':'Seleziona riga ')+(next??old));
                button.setAttribute('aria-pressed','false');
                button.textContent=gutter.textContent; gutter.replaceChildren(button);
                button.addEventListener('click',event=>select(event.shiftKey && anchor>=0?anchor:at,at));
            }
            batch.append(row);
        }
        viewport.append(batch); more.hidden=index===lines.length;
        more.textContent=en?`Show more lines (${index}/${lines.length})`:`Altre righe (${index}/${lines.length})`;
    }
    more.addEventListener('click',page);
    if (ask) {
        const selectionRow=(node:Node|null|undefined) => {
            const element=node?.nodeType===1 ? node as Element : node?.parentElement;
            const row=element?.closest<HTMLElement>('[data-diff-index]');
            return row && viewport.contains(row) ? Number(row.dataset.diffIndex) : undefined;
        };
        const selectText=()=> {
            const selection=document.defaultView?.getSelection?.();
            if (!selection || selection.isCollapsed) return;
            const start=selectionRow(selection.anchorNode),end=selectionRow(selection.focusNode);
            if (start!==undefined && end!==undefined) select(start,end);
        };
        viewport.addEventListener('mouseup',selectText); viewport.addEventListener('keyup',selectText);
        quote.addEventListener('click',async ()=>{
            if (quote.disabled || first<0) return;
            busy=true; quote.disabled=true;
            try { await ask(first,last); } finally { busy=false; quote.disabled=last-first>=80; }
        });
        description.textContent=en?'Select code or Shift-click line numbers':'Seleziona il codice o usa Maiusc sui numeri di riga';
        const bar=document.createElement('div'); bar.className='trace-diff-quote'; bar.append(description,quote); panel.append(bar);
    }
    panel.append(viewport,more); page(); return panel;
}
