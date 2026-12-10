import type { ClientApi, HostContext } from './api.ts';
import type { Project, ProjectExecutionContext } from '../src/contracts.ts';

interface Options {
  project?: Project; execution?: ProjectExecutionContext; host?: HostContext; english: boolean;
  canConfigure: boolean; configure(): void; bindEditor(): Promise<void>; current(): boolean;
  editorScoped?: boolean; editorMatch?: boolean;
}

/** The harness describes its execution binding; VS Code owns its filesystem and SCM UI. */
export function nativeWorkspacePanel(doc: Document, api: ClientApi, options: Options): HTMLElement {
  const t = (it:string,en:string) => options.english ? en : it;
  const el = <K extends keyof HTMLElementTagNameMap>(tag:K,text?:string,className?:string) => {
    const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;
  };
  const panel=el('section',undefined,'native-workspace'),feedback=el('p','','fine-print');
  feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
  const action=(label:string,run:()=>void|Promise<void>,disabled=false)=>{
    const button=el('button',label,'button subtle');button.type='button';button.disabled=disabled;
    button.addEventListener('click',async()=>{if(button.disabled||!options.current())return;button.disabled=true;feedback.textContent='';
      try{await run();}catch(error){if(options.current())feedback.textContent=error instanceof Error?error.message:t('Azione non disponibile.','Action unavailable.');}
      finally{if(options.current())button.disabled=disabled;}
    });return button;
  };
  panel.append(el('h2',options.editorScoped ? t('Cartella dell’editor','Editor folder') : t('Cartella di lavoro ed editor','Working folder and editor')));
  if (!options.editorScoped) panel.append(el('p',t('File, Git e connessioni remote si gestiscono in VS Code.','Manage files, Git and remote connections in VS Code.'),'fine-print'));
  const facts=el('dl',undefined,'git-details');
  const fact=(label:string,value:string)=>{const row=el('div'),valueNode=el('dd',value);valueNode.title=value;row.append(el('dt',label),valueNode);facts.append(row);};
  const execution=options.execution,target=execution?.target;
  fact(t('Editor corrente','Current editor'),[options.host?.machine||options.host?.host,options.host?.activeFolder||options.host?.folders?.map(folder=>folder.path).join(' · ')||options.host?.workspace].filter(Boolean).join(' · ')||t('Contesto editor non ancora ricevuto','Editor context not received yet'));
  fact(t('Cartella di lavoro','Working folder'),options.project?.name??t('Nessuna cartella di lavoro selezionata','No working folder selected'));
  if (!options.editorScoped) {
    fact(t('Esecuzione degli agenti','Agent execution'),target?[target.label,target.kind==='ssh'?'SSH':'coordinator',target.host].filter(Boolean).join(' · '):t('Non configurata','Not configured'));
    fact(t('Percorso collegato','Linked path'),execution?.directory??options.project?.workspace??t('Non configurato','Not configured'));
  }
  panel.append(facts);
  if (options.editorScoped) panel.append(el('p',options.editorMatch
    ? t('La squadra può lavorare in questa cartella con i permessi del progetto.','The team can work here with project permissions.')
    : t('I lavori avviati qui usano la root aperta in VS Code.','Work started here uses the open VS Code workspace root.'),'fine-print'));
  const binding=el('div',undefined,'row');
  if(options.canConfigure && (!options.editorScoped || options.editorMatch))binding.append(action(options.editorScoped
    ? t('Imposta le verifiche','Set verification') : t('Configura workspace','Configure workspace'),options.configure));
  if(!options.editorScoped && options.project && options.canConfigure)binding.append(action(t('Associa la cartella di VS Code…','Bind the VS Code folder…'),options.bindEditor,!api.editorFolder));
  panel.append(binding);
  if(execution && (!options.editorScoped || options.editorMatch)){
    const recipes=el('details');recipes.append(el('summary',t('Comandi autorizzati agli agenti','Commands authorized for agents')+' · '+execution.commands.length));
    if(execution.commands.length){const list=el('ul');for(const command of execution.commands)list.append(el('li',command.label));recipes.append(list);}
    else recipes.append(el('p',t('Nessun comando o ricetta di verifica configurato per questo server.','No commands or verification recipes are configured for this server.'),'fine-print'));
    panel.append(recipes);
  }
  const ide=el('div',undefined,'native-workspace-actions');
  ide.append(el('h3',t('Nella finestra VS Code corrente','In the current VS Code window')));
  const surfaceButtons=new Map<string,HTMLButtonElement>();
  for(const [surface,label] of [
    ['explorer',t('Apri Explorer di VS Code','Open VS Code Explorer')],
    ['sourceControl',t('Apri Source Control di VS Code','Open VS Code Source Control')],
    ['remoteExplorer',t('Apri Remote Explorer di VS Code','Open VS Code Remote Explorer')],
  ] as const){const button=action(label,()=>api.openIdeSurface?.(surface),!api.openIdeSurface);surfaceButtons.set(surface,button);ide.append(button);}
  if(api.ideSurfaces){
    const refresh=async()=>{
      for(const button of surfaceButtons.values())button.disabled=true;
      const surfaces=await api.ideSurfaces!();if(!options.current())return;
      for(const [surface,button] of surfaceButtons){
        const state=surfaces.find(item=>item.surface===surface);button.disabled=!api.openIdeSurface||!state?.available;
        button.title=state?.available?'':t('Vista non disponibile in questo editor. Verifica che l’estensione corrispondente sia attiva.','View unavailable in this editor. Check that its extension is active.');
      }
    };
    ide.append(action(t('Aggiorna viste dell’editor','Refresh editor views'),refresh));
    void refresh().catch(()=>{if(options.current())feedback.textContent=t('Viste dell’editor non verificate. Usa Aggiorna viste dell’editor per riprovare.','Editor views were not checked. Use Refresh editor views to retry.');});
  }
  panel.append(ide);
  const portal=el('div',undefined,'native-workspace-actions');portal.append(el('h3',t('Gestione nel gateway','Gateway management')));
  portal.append(el('p',t('Il portale gestisce server autorizzati e sincronizzazioni Git dei progetti remoti. I profili Git del gateway restano separati dalle credenziali Git di VS Code.','The portal manages authorized servers and Git synchronization for remote projects. Gateway Git profiles remain separate from VS Code Git credentials.'),'fine-print'));
  for(const [view,label] of [['servers',t('Gestisci server nel portale','Manage servers in the portal')],['workspace',t('Gestisci Git remoto nel portale','Manage remote Git in the portal')]] as const)
    portal.append(action(label,()=>api.openControlRoom?.({view,projectId:options.project?.id}),!api.openControlRoom||view==='workspace'&&!options.project));
  if (api.configure) portal.append(action(t('Configura gateway VS Code', 'Configure VS Code gateway'), () => api.configure?.()));
  panel.append(portal,feedback);return panel;
}
