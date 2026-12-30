/** Shared display taxonomy. These ranks never participate in inference routing. */
export function catalogTitles(english: boolean) {
  return english ? {chat:'Chat and code', creative:'Creative studio'} : {chat:'Chat e codice', creative:'Studio creativo'};
}

export function catalogProvider(kind: string): string | undefined {
  switch (kind) {
    case 'claude-cli': return 'Claude Code';
    case 'codex': return 'Codex';
    case 'antigravity': return 'Antigravity';
  }
}

export function catalogOrder(label: string, origin: string): number {
  const name = label.toLowerCase();
  if (origin === 'local') return name === 'dual strix' ? 0 : name.startsWith('accelerator-gpu') ? 1 : 2;
  if (origin === 'claude-cli' || origin === 'anthropic' || name.startsWith('claude')) return 3;
  if (origin === 'codex' || name.startsWith('codex')) return 4;
  if (origin === 'antigravity' || name.startsWith('antigravity')) return 5;
  return 6;
}

const creativeKinds = [
  {id:'creative:images', types:['image'], it:'Immagini e texture', en:'Images and textures'},
  {id:'creative:video', types:['video','shot'], it:'Video', en:'Video'},
  {id:'creative:3d', types:['mesh','rig','scene','character'], it:'Modelli 3D e rigging', en:'3D models and rigging'},
  {id:'creative:other', types:[], it:'Altri generatori', en:'Other generators'},
];

/** Group by supported operations, including new generators from discovery.
 * A versatile model is listed once per relevant family, never once per operation. */
export function creativeGroups<T extends {types: readonly string[], node?:string}>(items: readonly T[], english: boolean) {
  const groups = creativeKinds.map(kind=>({id:kind.id, title:english ? kind.en : kind.it, items:[] as T[]}));
  for (const item of items) {
    const families = new Set(item.types.map(type=>type.split('.')[0]));
    let matched = false;
    creativeKinds.forEach((kind,index)=>{
      if (!kind.types.some(type=>families.has(type))) return;
      groups[index]!.items.push(item);
      matched = true;
    });
    if (!matched) groups.at(-1)!.items.push(item);
  }
  return groups.filter(group=>group.items.length);
}
