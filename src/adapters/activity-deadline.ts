/**
 * A single invocation owns its clock. The caller can opt into extending it on
 * model progress. Cancellation and the coordinator's outer deadline always win.
 * Adapters report activity, never the model content that triggered it.
 */
export function activityDeadline(parent: AbortSignal, timeoutMs: number, onProgress?: () => void, label = 'Inference') {
    const controller = new AbortController();
    const signal = AbortSignal.any([parent, controller.signal]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    function expire() {
        controller.abort(new DOMException(label + ' timed out.', 'TimeoutError'));
    }
    function dispose() {
        clearTimeout(timer);
        timer = undefined;
        signal.removeEventListener('abort', dispose);
    }
    if (!signal.aborted) {
        timer = setTimeout(expire, timeoutMs);
        signal.addEventListener('abort', dispose, {once:true});
    }
    function progress() {
        if (!onProgress || timer === undefined || signal.aborted) return;
        clearTimeout(timer);
        timer = setTimeout(expire, timeoutMs);
        onProgress();
    }
    return {signal, progress, dispose};
}
