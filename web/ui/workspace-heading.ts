import { createIcon, type IconName } from './icons.ts';

export type WorkspaceAction = [button: HTMLButtonElement, icon: IconName];

/** Navigation and refresh stay at the end of the heading. Keep the original localized button names. */
export function workspaceHeading(doc: Document, icon: IconName, title: string, actions: WorkspaceAction[]) {
    const header = doc.createElement('header');
    header.className = 'git-row';
    const heading = doc.createElement('h2');
    heading.append(createIcon(doc, icon), title);
    const group = doc.createElement('div');
    group.className = 'git-actions';
    for (const [button, symbol] of actions) {
        const label = doc.createElement('span');
        label.className = 'sr-only';
        label.textContent = button.textContent;
        button.title = button.textContent;
        button.className = 'icon-button';
        button.replaceChildren(createIcon(doc, symbol), label);
        group.append(button);
    }
    header.append(heading, group);
    return header;
}
