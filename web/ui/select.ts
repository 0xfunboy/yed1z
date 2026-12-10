/** Let CSS truncate the closed value while the native picker keeps full option labels. */
export function prepareSelectLabel(select: HTMLSelectElement): void {
  const document = select.ownerDocument;
  const css = document.defaultView?.CSS;
  if (!css?.supports('appearance', 'base-select') || !css.supports('selector(select::picker(select))')
      || !css.supports('inline-size', 'anchor-size(self-inline)') || select.multiple
      || select.hasAttribute('size') || select.firstElementChild?.localName === 'button') return;

  const button = document.createElement('button');
  button.type = 'button';
  button.append(document.createElement('selectedcontent'));
  select.prepend(button);
}
