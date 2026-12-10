import english from './en.json' with { type: 'json' };

export type Language = 'it' | 'en';
export const LANGUAGE_KEY = 'yed1z_lang';
const messages: Record<string, string> = english;
const serverNameOptions = { numeric: true, sensitivity: 'base' } as const;
const serverNameCollators = {
  it: new Intl.Collator('it', serverNameOptions),
  en: new Intl.Collator('en', serverNameOptions),
};

/** Sort displayed names without changing the order used to choose a registration or root. */
export function serversByName<T extends { label: string }>(items: readonly T[], language: string): T[] {
  const { compare } = serverNameCollators[language === 'en' ? 'en' : 'it'];
  return items.toSorted((a, b) => compare(a.label, b.label));
}

export function readLanguage(win: Window): Language {
  try { return win.localStorage.getItem(LANGUAGE_KEY) === 'en' ? 'en' : 'it'; }
  catch { return 'it'; }
}

/** Format authored UI copy. Values in placeholders can be user text and are never translated. */
export function translator(doc: Document) {
  return (text: string | TemplateStringsArray, ...values: unknown[]): string => {
    if (typeof text === 'string') return doc.documentElement.lang === 'en' ? messages[text] ?? text : text;
    const key = text.reduce((result, segment, index) => result + (index ? `{${index - 1}}` : '') + segment, '');
    const template = doc.documentElement.lang === 'en' ? messages[key] ?? key : key;
    return template.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)]));
  };
}

/** Bind only the original shell markup, before rendering any project data. */
export function bindShellLanguage(root: HTMLElement, t: ReturnType<typeof translator>): () => void {
  const bindings: Array<() => void> = [];
  const walker = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const target = node;
    const original = target.nodeValue ?? '';
    if (Object.hasOwn(messages, original)) bindings.push(() => { target.nodeValue = t(original); });
  }
  for (const element of root.querySelectorAll('[title],[aria-label],[placeholder]')) {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      const original = element.getAttribute(attr);
      if (original && Object.hasOwn(messages, original)) bindings.push(() => element.setAttribute(attr, t(original)));
    }
  }
  return () => { for (const update of bindings) update(); };
}
