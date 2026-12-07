import { record } from './rpc.ts';

export function acpSelector(configs: Record<string, unknown>[], category: 'model' | 'thought_level') {
  const selects = configs.filter(option => option.type === 'select');
  return selects.find(option => option.category === category)
    ?? selects.find(option => option.category == null && option.id === category);
}

/** ACP permits both grouped and flat choices. Inspection and dispatch must
 * resolve exactly the same selectable upstream IDs. */
export function acpChoices(options: unknown, depth = 0): Record<string, unknown>[] {
  if (!Array.isArray(options) || depth > 4) return [];
  const choices: Record<string, unknown>[] = [];
  for (const raw of options.slice(0, 500)) {
    const row = record(raw);
    if (typeof row.value === 'string') choices.push(row);
    else choices.push(...acpChoices(row.options, depth + 1).slice(0, 500 - choices.length));
    if (choices.length === 500) break;
  }
  return choices;
}
