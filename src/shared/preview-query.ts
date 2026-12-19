export function previewDigest(value: unknown): value is string {
    return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

/** Match the native bridge and HTTP endpoint exactly, including repeated parameters. */
export function validPreviewQuery(params: URLSearchParams, server: boolean): boolean {
    return params.size === 2 && previewDigest(params.get('previewSha256')) && validPreviewPath(params.get('path'),server);
}

export function validPreviewPath(path: string | null, server: boolean): boolean {
    if (!path ||
        path.length > 4096 || path.startsWith('/') !== server || /[\\\p{Cc}]/u.test(path)) return false;
    return (server ? path.slice(1) : path).split('/').every(part => !!part && part !== '.' && part !== '..');
}
