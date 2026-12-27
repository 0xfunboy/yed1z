/** The draft and message endpoints accept JSON-escaped large-context text. */
export function isConversationTransfer(method: unknown, path: unknown): boolean {
  if (typeof path !== 'string') return false;
  return (method === 'PUT' || method === 'GET') && /^\/api\/projects\/[a-zA-Z0-9_-]+\/drafts\/[a-zA-Z0-9_-]+$/.test(path)
    || (method === 'PATCH' || method === 'GET') && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/queue\/[a-zA-Z0-9_-]+$/.test(path)
    || method === 'POST' && /^\/api\/conversations\/[a-zA-Z0-9_-]+\/(?:messages|rewrite)$/.test(path);
}

/** Base64 file bodies are accepted only on create-only Explorer routes. */
export function isExplorerUpload(method: unknown, path: unknown): boolean {
  return method === 'POST' && typeof path === 'string' &&
    /^\/api\/(?:workbench\/servers\/(?:configured(?:%3[aA]|:))?[a-zA-Z0-9_-]+|projects\/[a-zA-Z0-9_-]+\/files)\/upload$/.test(path);
}

export function gatewayTimeoutMs(method: unknown, path: unknown): number {
  if (method === 'GET' && typeof path === 'string' && /^\/api\/bootstrap(?:\?|$)/u.test(path)) return 20_000;
  return isConversationTransfer(method, path) ? 300_000 : 120_000;
}
