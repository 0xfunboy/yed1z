import type { ModelRoute } from '../src/contracts.ts';
import { modelDirectory, sectionModelLabel } from './catalog-source.ts';

type Directory = ReturnType<typeof modelDirectory>;

/** Use the same section labels and route ordering for project roles, worker
 * pools and fallback grants as the chat picker. Submission keeps route IDs. */
export function appendModelOptions<T>(container: HTMLElement, directory: Directory, items: T[],
    routeOf: (item: T) => ModelRoute, option: (item: T, label: (name: string) => string) => HTMLElement): void {
    const doc = container.ownerDocument;
    for (const {section, items: members} of directory.group(items, routeOf)) {
        const group = doc.createElement('div');
        group.className = 'model-option-group';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', section.title);
        const title = doc.createElement('strong');
        title.className = 'field-label';
        title.textContent = section.title;
        group.append(title);
        if (section.detail) {
            const detail = doc.createElement('span'); detail.className = 'fine-print'; detail.textContent = section.detail;
            group.append(detail);
        }
        for (const item of members) {
            const route = routeOf(item);
            group.append(option(item, name => [directory.modelLabel(route, sectionModelLabel(name, section)),
                directory.connectionDetail(route)].filter(Boolean).join(' · ')));
        }
        container.append(group);
    }
}
