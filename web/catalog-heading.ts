import { catalogTitles } from './catalog-groups.ts';
import { createIcon } from './ui/icons.ts';

export function catalogHeading(doc:Document, kind:'chat'|'creative', english:boolean): HTMLHeadingElement {
  const heading=doc.createElement('h2');
  heading.className='catalog-category';
  heading.dataset.catalogCategory=kind;
  heading.append(createIcon(doc,kind==='chat'?'chip':'image'), catalogTitles(english)[kind]);
  return heading;
}
