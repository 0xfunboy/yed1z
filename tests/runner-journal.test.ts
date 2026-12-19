import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { RunnerJournal } from '../src/execution/runner-journal.ts';

async function fixture(t:test.TestContext) {
  const dir = await mkdtemp(path.join(tmpdir(), 'yed1z-journal-'));
  t.after(() => rm(dir, {recursive:true,force:true,maxRetries:3}));
  return dir;
}

function checkJournal(directory:string, existing:boolean) {
  const journal = new RunnerJournal(directory, []);
  try {
    assert.equal(journal.db.prepare('PRAGMA journal_mode').get()?.journal_mode, 'wal');
    assert.equal(journal.db.prepare('PRAGMA synchronous').get()?.synchronous, 2);
    assert.equal(journal.db.prepare('PRAGMA busy_timeout').get()?.timeout, 5000);
    assert.equal(journal.db.prepare('SELECT count(*) AS total FROM receipts').get()?.total, 0);
    if (existing) assert.throws(() => journal.fence(6), {code:'RUNNER_FENCED'});
  } finally { journal.close(); }
}

async function race(directory:string, existing:boolean, count:number, blocker?:DatabaseSync) {
  // Start independent SQLite connections together after all module imports.
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const workers = Array.from({length:count}, () => new Worker(new URL(import.meta.url), {
    workerData:{directory,existing,gate}
  }));
  try {
    await Promise.all(workers.map(worker => once(worker, 'message')));
    const done = workers.map(worker => once(worker, 'exit').then(([code]) => assert.equal(code, 0)));
    Atomics.store(gate, 0, 1);
    Atomics.notify(gate, 0);
    // Keep an actual exclusive transaction across the first busy-handler wait.
    if (blocker) done.push(wait(350).then(() => blocker.exec('ROLLBACK')));
    await Promise.all(done);
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
  }
}

if (!isMainThread) {
  const {directory,existing,gate} = workerData;
  parentPort!.postMessage('ready');
  assert.notEqual(Atomics.wait(gate, 0, 0, 15_000), 'timed-out');
  checkJournal(directory, existing);
} else {
  for (const existing of [false,true]) test('runner journal concurrent ' + (existing ? 'WAL reopen preserves fencing' : 'first open initializes WAL'), async t => {
    const dir = await fixture(t);
    if (existing) {
      const seed = new RunnerJournal(dir, []);
      try { seed.fence(7); } finally { seed.close(); }
    }
    await race(dir, existing, 4);
    checkJournal(dir, existing);
  });

  test('runner journal waits for a concurrent exclusive transaction during startup', async t => {
    const dir = await fixture(t);
    const blocker = new DatabaseSync(path.join(dir, 'receipts.sqlite'));
    try {
      blocker.exec('BEGIN EXCLUSIVE');
      await race(dir, false, 1, blocker);
    } finally { blocker.close(); }
    checkJournal(dir, false);
  });

  test('runner journal fails closed on invalid storage', async t => {
    const dir = await fixture(t);
    await writeFile(path.join(dir, 'receipts.sqlite'), 'invalid sqlite file');
    assert.throws(() => new RunnerJournal(dir, []), {code:'ERR_SQLITE_ERROR',errcode:26});
  });
}
