const hour=60*60*1000;

/** Some steps of a multi-view job advance less than one displayed percent.
 * Count that movement, but ignore repeated messages and periodic status polls. */
export function watchJob(controller:AbortController,report:(percent:number)=>void){
    const stalled=()=>controller.abort(Error('Media inactivity timeout'));
    const deadline=setTimeout(()=>controller.abort(Error('Media execution timeout')),12*hour);
    let idle=setTimeout(stalled,hour);
    let progress=0;
    return {
        advance(value:number) {
            if(controller.signal.aborted || !(value>progress && value<=100))return;
            clearTimeout(idle);
            idle=setTimeout(stalled,hour);
            const previous=Math.round(progress);
            progress=value;
            if(Math.round(value)>previous)report(Math.round(value));
        },
        close() {
            clearTimeout(idle);
            clearTimeout(deadline);
        }
    };
}
