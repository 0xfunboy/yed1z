import { readJSON } from '../adapters/http-utils.ts';
import { validGitLogin } from '../shared/git-identity.ts';
import { AppError, timeoutSignal } from '../util.ts';

/** Use the token only for the authenticated GitHub account lookup. No provider response or transport error is surfaced. */
export async function verifyGitHubLogin(token: string, shutdown: AbortSignal): Promise<string> {
    const signal = timeoutSignal(10000,shutdown);
    let status: number | undefined;
    try {
        const reply = await fetch('https://api.github.com/user', {
            method:'GET', redirect:'error', signal,
            headers:{ Authorization:'Bearer '+token, Accept:'application/vnd.github+json', 'User-Agent':'YED1Z' },
        });
        status = reply.status;
        if (status === 200) {
            const account = await readJSON(reply,signal,64 * 1024) as {login?:unknown} | null;
            signal.throwIfAborted();
            if (validGitLogin(account?.login)) return account.login;
        } else await reply.body?.cancel();
    } catch {
        if (signal.aborted) throw new AppError(504,'GIT_IDENTITY_TIMEOUT','GitHub non ha risposto in tempo. Riprova.');
    }
    if (status === 401 || status === 403)
        throw new AppError(422,'GIT_IDENTITY_AUTH','GitHub ha rifiutato la verifica. Controlla il token e riprova.');
    throw new AppError(502,'GIT_IDENTITY_UNAVAILABLE','Verifica del profilo GitHub non disponibile. Riprova più tardi.');
}
