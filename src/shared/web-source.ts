/** Accept only public HTTP(S) result URLs for display, never as fetch targets. */
export function publicWebUrl(link: string): URL | undefined {
    try {
        const url = new URL(link);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port || url.href.length > 2000) return;
        if (!url.hostname.includes('.') || /^\d[\d.]*$/u.test(url.hostname) || /\.(?:local|localhost|internal|lan)$/iu.test(url.hostname)) return;
        return url;
    } catch { /* Invalid result URL. */ }
}
