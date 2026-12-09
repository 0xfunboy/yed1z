/** A single portable directory name, never a path. */
export function validFolderName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 120 && value === value.trim() &&
    !/[<>:"/\\|?*\p{Cc}]/u.test(value) && !value.endsWith('.') &&
    !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(value);
}
