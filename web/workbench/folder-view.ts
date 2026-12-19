import type { DirectoryListing, WorkbenchDirectoryEntry } from '../../src/workbench-types.ts';
import { createIcon, type IconName } from '../ui/icons.ts';

type FolderViewOptions = {
  t: (it: string, en: string) => string;
  entry: (item: WorkbenchDirectoryEntry) => HTMLButtonElement;
  navigate: (relative: string) => void;
  search: (value: string) => void;
  refresh: () => void;
};

/** The large file pane and sidebar use the same validated listings and actions. */
export function folderView(host: HTMLElement, options: FolderViewOptions) {
  const { t, navigate } = options;
  const doc = host.ownerDocument;
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => {
    const node = doc.createElement(tag);
    node.className = name;
    return node;
  };
  const button = (label: string, icon: IconName | undefined, action: () => void) => {
    const node = element('button', icon ? 'wb-button wb-icon-button' : 'wb-button');
    node.type = 'button';
    node.title = label;
    node.setAttribute('aria-label', label);
    if (icon) node.append(createIcon(doc, icon)); else node.textContent = label;
    node.addEventListener('click', action);
    return node;
  };
  const header = element('div', 'wb-folder-header');
  const crumbs = element('nav', 'wb-folder-breadcrumbs');
  crumbs.setAttribute('aria-label', t('Percorso della cartella', 'Folder path'));
  const search = element('input', 'wb-folder-search');
  search.type = 'search';
  search.placeholder = t('Cerca per nome…', 'Find by name…');
  search.setAttribute('aria-label', t('Cerca file per nome', 'Find files by name'));
  search.addEventListener('input', () => options.search(search.value));
  const grid = element('div', 'wb-folder-grid');
  const count = element('span', 'wb-folder-count');
  count.setAttribute('role','status');
  let key = '', shown = 0, pendingFocus = false, focusOnReturn = '';
  const up = () => navigate(key.split('/').slice(0,-1).join('/'));
  const parent = button(t('Cartella superiore','Parent folder'), 'up', up);
  const refresh = button(t('Aggiorna cartella','Refresh folder'), 'refresh', options.refresh);
  header.append(parent, crumbs, count, refresh, search);
  const content = element('div', 'wb-folder-content');
  content.tabIndex = -1;
  content.append(grid);
  host.replaceChildren(header, content);

  // Roving focus avoids hundreds of tab stops. The actual column count
  // follows the pane width, including a resized sidebar in the webview.
  grid.addEventListener('keydown', event => {
    const active = (event.target as Element).closest('.wb-folder-tile');
    if (!active || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','Backspace'].includes(event.key)) return;
    if (event.key === 'Backspace' || (event.altKey && event.key === 'ArrowUp')) {
      if (!parent.disabled) { event.preventDefault(); up(); }
      return;
    }
    const columns = Math.max(1, doc.defaultView!.getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    const index = Array.prototype.indexOf.call(grid.children, active);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? grid.children.length-1 :
      index + (event.key === 'ArrowUp' ? -columns : event.key === 'ArrowDown' ? columns : event.key === 'ArrowLeft' ? -1 : 1);
    event.preventDefault();
    (grid.children[Math.min(grid.children.length-1, Math.max(0,next))] as HTMLElement).focus();
  });
  grid.addEventListener('focusin', event => {
    const target = event.target as HTMLButtonElement;
    if (target.tabIndex !== -1) return;
    const previous = grid.querySelector<HTMLElement>('[tabindex="0"]');
    if (previous) previous.tabIndex = -1;
    target.tabIndex = 0;
  });
  const start = (relative: string, root: string, query = '') => {
    pendingFocus = grid.contains(doc.activeElement) || crumbs.contains(doc.activeElement) || parent === doc.activeElement;
    focusOnReturn = key.split('/').slice(0,-1).join('/') === relative ? key.split('/').at(-1)! : '';
    key = relative;
    shown = 0;
    count.textContent = '';
    crumbs.replaceChildren();
    const parts = key ? key.split('/') : [];
    const rootName = root.split(/[/\\]/u).filter(Boolean).at(-1) ?? (root || t('Cartella','Folder'));
    [rootName, ...parts].forEach((name, i) => {
      const item = button(name, undefined, () => navigate(parts.slice(0,i).join('/')));
      if (i===0) item.title = root;
      if (i===parts.length) item.setAttribute('aria-current','page');
      if (i) crumbs.append(createIcon(doc,'chevron'));
      crumbs.append(item);
    });
    crumbs.scrollLeft = crumbs.scrollWidth;
    parent.disabled = !key;
    if (search.value !== query) search.value = query;
    grid.replaceChildren();
    content.replaceChildren(grid);
    content.scrollTop = 0;
    content.setAttribute('aria-busy','true');
  };
  const show = (result: DirectoryListing, searchMode = false, more = false) => {
    const fragment = doc.createDocumentFragment();
    let returnTarget: HTMLButtonElement | undefined;
    for (const entry of result.entries) {
      const tile = options.entry(entry);
      tile.classList.add('wb-folder-tile');
      tile.dataset.kind = entry.kind;
      tile.tabIndex = shown++ === 0 ? 0 : -1;
      if (entry.name === focusOnReturn) returnTarget = tile;
      if (searchMode) {
        const relative = entry.path.slice(result.rootPath.length).replace(/^[/\\]/u, '');
        const directory = relative.slice(0, -entry.name.length).replace(/[/\\]$/u,'');
        if (directory) {
          const label = element('small','wb-folder-location');
          label.textContent = directory;
          tile.append(label);
          tile.setAttribute('aria-label', tile.getAttribute('aria-label')+' · '+directory);
        }
      }
      fragment.append(tile);
    }
    grid.append(fragment);
    content.querySelector('.wb-help')?.remove();
    content.setAttribute('aria-busy',String(more));
    count.textContent = shown+' '+(shown===1 ? t('elemento','item') : t('elementi','items'));
    if (result.browseOnly) count.textContent += t(' · Sola lettura',' · Read only');
    if (!shown && !more) {
      const note = element('p','wb-help');
      note.id = 'wb-explorer-empty';
      note.textContent = searchMode ? t('Nessun file trovato','No files found') : t('Cartella vuota.', 'Empty folder.');
      content.append(note);
    }
    if (pendingFocus) {
      (returnTarget ?? (grid.firstElementChild as HTMLElement | null) ?? content).focus();
      pendingFocus = false;
    }
  };
  const message = (text: string, retry?: () => void) => {
    content.querySelector('.wb-error')?.remove();
    const note = element('p',retry ? 'wb-error' : 'wb-help');
    note.textContent = text;
    if (retry) {
      note.setAttribute('role','alert');
      note.append(button(t('Riprova','Retry'),undefined,retry));
      content.setAttribute('aria-busy','false');
    }
    if (retry) content.prepend(note); else content.append(note);
  };
  const reveal = (name: string, description: string, copyPath: () => void) => {
    const tile = Array.from(grid.querySelectorAll<HTMLButtonElement>('.wb-folder-tile')).find(
      item => item.dataset.path?.split(/[\\/]/).at(-1) === name);
    if (!tile) return;
    tile.setAttribute('aria-current','true');
    const note = element('div','wb-file-location');
    const label = element('span','');
    label.setAttribute('role','status');
    label.textContent = description;
    note.append(label,button(t('Copia percorso','Copy path'),'copy',copyPath));
    content.prepend(note);
    // A cached grid may render before the activity switch focuses its heading.
    queueMicrotask(()=>{
      if (!tile.isConnected || tile.closest('[hidden]')) return;
      tile.focus({preventScroll:true});
      tile.scrollIntoView?.({block:'nearest'});
    });
  };
  return { start, show, search, message, content, reveal };
}
