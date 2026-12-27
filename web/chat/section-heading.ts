/** Keep each divider with the following field when a narrow panel wraps. */
export function appendField(parent: HTMLElement, field: HTMLElement | string): void {
    const group = parent.ownerDocument.createElement('span');
    group.className = 'section-field';
    const separator = parent.ownerDocument.createElement('span');
    separator.className = 'section-separator';
    separator.setAttribute('aria-hidden', 'true');
    separator.textContent = ' | ';
    group.append(separator, field);
    parent.append(group);
}
