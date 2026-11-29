import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeNativeAction } from '../src/orchestration/authority.ts';

// These callbacks are the native adapter's approval boundary. Existing grants
// and an operator's later answer both require current authority at dispatch.
test('native execution rechecks authority after an operator approval and before accepting a run grant', async () => {
    let allowed = true, calls = 0;
    const authorize = () => { calls++; if (!allowed) throw new Error('authority revoked'); };
    await assert.rejects(authorizeNativeAction({ readOnly: false, signal: new AbortController().signal, granted: false,
        assertAuthorized: authorize, requestApproval: async () => { allowed = false; return true; }
    }), /authority revoked/);
    assert.equal(calls, 2);

    calls = 0;
    await assert.rejects(authorizeNativeAction({ readOnly: false, signal: new AbortController().signal, granted: true,
        assertAuthorized: authorize, requestApproval: async () => assert.fail('No prompt for an existing run grant')
    }), /authority revoked/);
    assert.equal(calls, 1);

    allowed = true; calls = 0;
    assert.equal(await authorizeNativeAction({ readOnly: false, signal: new AbortController().signal, granted: true,
        assertAuthorized: authorize, requestApproval: async () => assert.fail('No duplicate approval')
    }), true);
    assert.equal(calls, 2);
});

test('native read-only denial and cancellation cannot become an approved action', async () => {
    assert.equal(await authorizeNativeAction({ readOnly: true, signal: new AbortController().signal, granted: true,
        assertAuthorized: () => assert.fail('A read-only turn has no write approval path'), requestApproval: async () => true
    }), false);
    const controller = new AbortController();
    await assert.rejects(authorizeNativeAction({ readOnly: false, signal: controller.signal, granted: false,
        assertAuthorized: () => {}, requestApproval: async () => { controller.abort(new Error('cancelled while awaiting approval')); return true; }
    }), /cancelled while awaiting approval/);
});
