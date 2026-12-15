import assert from 'node:assert/strict';
import test from 'node:test';
import {watchJob} from './deadline.ts';

const hour=3_600_000;

test('real progress extends the idle deadline even below a displayed percent',t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const controller=new AbortController();
    const seen:number[]=[];
    const watch=watchJob(controller,value=>seen.push(value));
    t.mock.timers.tick(hour-1);
    watch.advance(10);
    t.mock.timers.tick(hour-1);
    watch.advance(10.41);
    t.mock.timers.tick(hour-1);
    for(const value of [10.41,9,NaN,Infinity])watch.advance(value);
    assert.equal(controller.signal.aborted,false);
    t.mock.timers.tick(1);
    assert.equal(controller.signal.reason.message,'Media inactivity timeout');
    watch.advance(20);
    assert.deepEqual(seen,[10]);
    watch.close();
});

test('continued sampling cannot extend the twelve hour limit',t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const controller=new AbortController();
    const watch=watchJob(controller,()=>{});
    for(let i=1;i<=23;i++) {
        t.mock.timers.tick(hour/2);
        watch.advance(i);
    }
    assert.equal(controller.signal.aborted,false);
    t.mock.timers.tick(hour/2);
    assert.equal(controller.signal.reason.message,'Media execution timeout');
    watch.close();
});

test('closing a completed job clears both deadlines',t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const controller=new AbortController();
    const watch=watchJob(controller,()=>{});
    watch.advance(95);
    watch.close();
    t.mock.timers.tick(13*hour);
    assert.equal(controller.signal.aborted,false);
});
