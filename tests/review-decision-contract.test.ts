import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReview, parseReviewShape } from '../src/orchestration/structured-output.ts';

const approved = { approved: true, issues: [], summary: 'The current candidate matches the requested bytes.' };

test('legacy review decisions preserve their explicit verdict and optional method', () => {
    assert.deepEqual(parseReview(JSON.stringify(approved)), approved);
    assert.deepEqual(parseReview(JSON.stringify({ ...approved, methodCandidate: null })), approved);
    const methodCandidate = { title: 'Read before review', content: 'Compare current file bytes with current receipts.' };
    assert.deepEqual(parseReview(JSON.stringify({ ...approved, methodCandidate })), { ...approved, methodCandidate });
    const undecided = { approved: false, issues: [], summary: 'The reviewer did not approve this candidate.' };
    assert.deepEqual(parseReview(JSON.stringify(undecided)), undecided, 'An empty issue list never upgrades a negative verdict');
});

test('nonblocking notes remain explicit observations without changing approval', () => {
    const notes = ['The recorded SHA was supplied by read_file; no separate hash command was executed.', 'Osservazione: 東京\r\n'];
    const positive = { ...approved, notes };
    assert.deepEqual(parseReview(JSON.stringify(positive)), positive);
    const negative = { approved: false, issues: ['Current file bytes differ from the requested value.'], summary: 'Correction is required.', notes };
    assert.deepEqual(parseReview(JSON.stringify(negative)), negative, 'Notes cannot downgrade a blocker into an approved decision');
    assert.deepEqual(parseReview(JSON.stringify({ ...approved, notes: [] })), { ...approved, notes: [] });
});

test('contradictory approval is preserved by shape decoding and rejected at decision admission', () => {
    for (const issues of [['Current implementation violates the requirement.'], ['Hash was not recalculated, but the file reader confirms it.'], ['']]) {
        const decision = { ...approved, issues, notes: ['A note does not cancel the issue.'] };
        const text = JSON.stringify(decision);
        assert.deepEqual(parseReviewShape(text), decision, 'Transport decoding must not silently rewrite the verdict');
        assert.throws(() => parseReview(text), { code: 'REVIEW_DECISION_CONFLICT', status: 502 });
        assert.equal(JSON.stringify(decision), text, 'The original payload remains immutable for diagnostics and bounded repair');
    }
});

test('negative reviews with real blockers remain failed decisions', () => {
    const decision = { approved: false, issues: ['A required source was denied.', 'The observed output differs.'], summary: 'Verification failed.' };
    assert.deepEqual(parseReviewShape(JSON.stringify(decision)), decision);
    assert.deepEqual(parseReview(JSON.stringify(decision)), decision);
});

test('review shape rejects malformed fields and oversized observations instead of truncating blockers', () => {
    const malformed = [
        {}, { ...approved, approved: 'true' }, { ...approved, issues: null }, { ...approved, issues: [1] },
        { ...approved, notes: null }, { ...approved, notes: 'observation' }, { ...approved, notes: [false] },
        { ...approved, summary: null }, { ...approved, authority: 'admin' },
        { ...approved, issues: Array(31).fill('blocker') }, { ...approved, issues: ['x'.repeat(2001)] },
        { ...approved, notes: Array(31).fill('note') }, { ...approved, notes: ['x'.repeat(2001)] },
        { ...approved, summary: 'x'.repeat(20001) },
        { ...approved, methodCandidate: [] }, { ...approved, methodCandidate: { title: 'missing content' } },
        { ...approved, methodCandidate: { title: 't'.repeat(201), content: 'method' } },
        { ...approved, methodCandidate: { title: 'method', content: 'x'.repeat(10001) } },
        { ...approved, methodCandidate: { title: 'method', content: 'method', execute: true } },
    ];
    for (const value of malformed) {
        assert.throws(() => parseReviewShape(JSON.stringify(value)), { code: 'REVIEW' });
        assert.throws(() => parseReview(JSON.stringify(value)), { code: 'REVIEW' });
    }
    for (const text of ['plain prose', '[true]', '{"approved":']) assert.throws(() => parseReviewShape(text), { code: 'FORMAT' });
    const boundary = { approved: false, issues: Array(30).fill('b'.repeat(2000)), notes: Array(30).fill('n'.repeat(2000)), summary: 's'.repeat(20000),
        methodCandidate: { title: 't'.repeat(200), content: 'm'.repeat(10000) } };
    assert.deepEqual(parseReview(JSON.stringify(boundary)), boundary);
});
