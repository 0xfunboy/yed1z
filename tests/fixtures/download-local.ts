// Preload only in the SSH fixture. Keep the actual runner, journal, publisher
// and integrity checks while replacing the outgoing HTTP request with bytes.
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Socket } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';

Socket.prototype.connect=()=>{throw new Error('No external network in the download fixture.');};
registerHooks({resolve(specifier,context,next) {
    if (context.parentURL?.endsWith('/execution/download.ts') && specifier==='../adapters/vendor/providers/transport.ts')
        return {shortCircuit:true,url:import.meta.url};
    return next(specifier,context);
}});

export async function pinnedFetch(url:URL,{signal}:{signal:AbortSignal}) {
    while (!existsSync(process.env.RELEASE_DOWNLOADS!)) await wait(25,undefined,{signal});
    const bytes=url.pathname.split('/').at(-1)!;
    return new Response(bytes,{headers:{'Content-Length':String(bytes.length)}});
}
