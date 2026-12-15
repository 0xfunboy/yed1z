import type { GitIdentityState } from '../src/contracts.ts';
import { validGitHubToken } from '../src/shared/git-identity.ts';
import { ApiError, type ClientApi } from './api.ts';
import { openDialog } from './ui/dialog.ts';
import { createIcon } from './ui/icons.ts';

const endpoint = '/api/git-profiles/identity';

/** One personal preference, shared by the Git sidebar and the conversation's workspace panel. */
export class GitIdentityControl {
  private root: HTMLElement;
  private api: ClientApi;
  private userId?: string;
  private state?: GitIdentityState;
  private trusted = false;
  private attempted = false;
  private pending = false;
  private dialog?: HTMLDialogElement;
  private buttons = new Map<'panel'|'sidebar',HTMLButtonElement>();
  revision = 0;

  constructor(root: HTMLElement, api: ClientApi) {
    this.root = root;
    this.api = api;
  }
  private t(it: string, en: string) { return this.root.ownerDocument.documentElement.lang === 'en' ? en : it; }

  update(userId: string | undefined, state?: GitIdentityState, snapshot = this.revision) {
    if (userId !== this.userId || (!!this.state !== !!state)) {
      this.revision++;
      this.dialog?.close();
      this.userId = userId;
      this.pending = this.attempted = false;
      this.buttons.clear();
    } else if (snapshot !== this.revision || this.pending) return;
    this.state = state;
    this.repaint();
    this.detect();
  }

  hostChanged(trusted: boolean) {
    if (this.trusted === trusted) return;
    this.trusted = trusted;
    this.dialog?.close();
    this.checkSession();
  }

  checkSession() {
    this.attempted = false;
    this.detect();
  }

  private detect() {
    if (!this.api.native || !this.trusted || !this.state || this.state.identity || this.state.autoLinkDisabled ||
        !this.userId || this.pending || this.attempted || this.dialog?.open) return;
    this.attempted = true;
    void this.change('POST', {source:'vscode',auto:true}).catch(() => {
      // Startup stays silent. Explicit sign-in reports its own failure in the dialog.
    });
  }

  private async change(method: 'POST'|'DELETE', body: Record<string,unknown>) {
    if (this.pending || !this.userId) return false;
    const revision = ++this.revision;
    this.pending = true;
    this.repaint();
    try {
      const result = await this.api.request<GitIdentityState & {skipped?:boolean}>(method,endpoint,{...body,expectedUserId:this.userId});
      if (revision !== this.revision || result.skipped) return false;
      this.state = result;
      return true;
    } finally {
      if (revision === this.revision) {
        this.revision++;
        this.pending = false;
        this.repaint();
      }
    }
  }

  button(location: 'panel'|'sidebar') {
    if (!this.state || !this.userId) return;
    const button = this.root.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'button subtle git-identity-button';
    button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click', () => this.open());
    this.buttons.set(location,button);
    this.repaint();
    return button;
  }

  private repaint() {
    for (const [location,button] of this.buttons) {
      const doc = button.ownerDocument;
      const login = this.state?.identity?.login;
      const label = login ? 'GitHub · @' + login : this.t('Collega GitHub','Connect GitHub');
      const title = location === 'panel' ? this.t('Profilo personale','Personal profile') + ' · ' + label : label;
      if (button.title !== title) {
        const name = doc.createElement('span');
        name.textContent = title;
        button.title = title;
        button.replaceChildren(createIcon(doc,'person'),name,createIcon(doc,'chevron'));
      }
      button.disabled = this.pending;
    }
  }

  private open() {
    if (!this.state || !this.userId || this.pending || this.dialog?.open) return;
    const doc = this.root.ownerDocument;
    const t = (it: string,en: string) => this.t(it,en);
    const identity = this.state.identity;
    const {dialog,body} = openDialog(this.root, {
      title:t('Profilo GitHub','GitHub profile'), closeLabel:t('Chiudi','Close'), className:'git-identity-dialog',
      description:t('Collega il tuo nome GitHub al profilo YED1Z. I modelli lo vedranno nelle tue chat private.',
        'Link your GitHub username to your YED1Z profile. Models will see it in your private chats.')
    });
    this.dialog = dialog;
    const note = (text:string) => {
      const p=doc.createElement('p'); p.className='fine-print'; p.textContent=text; body.append(p);
    };
    const error = doc.createElement('p'); error.setAttribute('role','alert'); error.className='git-identity-error';
    const action = (label:string,kind:string,run:()=>Promise<boolean>) => {
      const button = doc.createElement('button'); button.type='button';button.className='button '+kind;button.textContent=label;
      button.addEventListener('click',async () => {
        if(this.pending || !dialog.open)return;
        error.textContent='';
        for(const other of body.querySelectorAll('button'))other.disabled=true;
        try {
          if(await run()) dialog.close();
          else error.textContent=t('Accesso annullato.','Sign-in cancelled.');
        } catch(reason) {
          const code = reason instanceof ApiError ? reason.code : '';
          error.textContent=code==='GIT_IDENTITY_INVALID' || code==='GIT_IDENTITY_AUTH'
            ? t('Controlla il token personale di GitHub e riprova.','Check your GitHub personal access token and try again.')
            : code==='GIT_IDENTITY_CHANGED' || code==='GIT_IDENTITY_ACCOUNT_CHANGED'
              ? t('Il profilo è cambiato. Riapri Git.','Profile changed. Reopen Git.')
              : this.api.native ? t('Accesso non completato. Verifica gli account di VS Code.','Sign-in did not finish. Check your VS Code accounts.')
              : t('GitHub non è raggiungibile. Riprova più tardi.','GitHub could not be reached. Try again later.');
        } finally {
          for(const other of body.querySelectorAll('button'))other.disabled=false;
        }
      });
      body.append(button);
      return button;
    };
    if (identity) {
      const account = doc.createElement('strong');
      account.textContent='@'+identity.login+' · '+(identity.source==='vscode'?'VS Code':'GitHub');
      body.append(account);
      note(t('Scollegando il profilo disattivi il collegamento automatico. Gli account di sincronizzazione restano invariati.',
        'Disconnecting turns off automatic linking. Your sync accounts stay unchanged.'));
      action(t('Scollega profilo','Disconnect profile'),'subtle',()=>this.change('DELETE',{}));
    } else {
      note(t('Per pull e push usa gli account di sincronizzazione o il controllo del codice sorgente di VS Code.',
        'For pull and push, use your sync accounts or VS Code Source Control.'));
      if (this.api.native) {
        if (this.trusted) {
          note(t('Solo il nome utente viene condiviso con YED1Z. Il token resta in VS Code.',
            'Only your username is shared with YED1Z. The token stays in VS Code.'));
          action(t('Continua con VS Code','Continue with VS Code'),'primary',()=>this.change('POST',{source:'vscode',auto:false})).focus();
        } else note(t('Apri una finestra attendibile di VS Code per accedere.','Open a trusted VS Code window to sign in.'));
      } else if (!doc.defaultView?.isSecureContext) {
        note(t('Apri YED1Z su HTTPS o localhost per collegare GitHub.','Open YED1Z over HTTPS or localhost to link GitHub.'));
      } else {
        const label=doc.createElement('label');
        const input=doc.createElement('input');
        input.type='password';input.autocomplete='off';input.spellcheck=false;input.maxLength=4011;
        label.append(t('Token personale GitHub','GitHub personal access token'),input);
        body.append(label);
        const link=doc.createElement('a');
        link.href='https://github.com/settings/personal-access-tokens/new';
        link.target='_blank';link.rel='noopener noreferrer';
        link.textContent=t('Crea un token su GitHub','Create a token on GitHub');
        body.append(link);
        note(t('Basta un token fine-grained senza permessi aggiuntivi. YED1Z lo usa una sola volta per verificare il nome e lo scarta.',
          'A fine-grained token with no additional permissions is enough. YED1Z uses it once to verify your username and discards it.'));
        const submit=action(t('Verifica e collega','Verify and link'),'primary',async()=>{
          const token=input.value.trim(); input.value='';
          if (!validGitHubToken(token)) throw new ApiError('',400,'GIT_IDENTITY_INVALID');
          return this.change('POST',{source:'github',token});
        });
        input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submit.click();}});
        dialog.addEventListener('close',()=>{input.value='';},{once:true});
        input.focus();
      }
    }
    body.append(error);
    dialog.addEventListener('close',()=>{if(this.dialog===dialog)this.dialog=undefined;},{once:true});
  }
}
