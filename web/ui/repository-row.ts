let detailSequence = 0;

/** One action per repository. Keep the details separate from the button's
 * accessible name, so keyboard navigation announces both in order. */
export function repositoryRow(button: HTMLButtonElement, description: string) {
    const doc = button.ownerDocument;
    const row = doc.createElement('div');
    row.className = 'wb-repository';
    const detail = doc.createElement('small');
    detail.className = 'wb-repository-detail';
    detail.id = 'wb-repository-detail-' + ++detailSequence;
    detail.textContent = description;
    button.setAttribute('aria-describedby', detail.id);
    row.append(button, detail);
    return row;
}
