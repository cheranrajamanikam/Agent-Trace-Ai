import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TapeMismatchError,
  TapePlayer,
  TapeRecorder,
  findFirstWrongTurn,
  redactData,
} from '../dist/index.js';

test('redactData scrubs sensitive keys and tokens', () => {
  const cleaned = redactData({
    api_key: 'ft_live_secret1234567890',
    note: 'token sk-abcdefghijklmnop',
    ok: 'visible',
  });
  assert.equal(cleaned.api_key, '[REDACTED]');
  assert.equal(cleaned.note.includes('sk-abc'), false);
  assert.equal(cleaned.ok, 'visible');
});

test('TapeRecorder and TapePlayer replay and detect divergence', async () => {
  const rec = new TapeRecorder('ts-support-agent', { amount: 450 });
  const c = await rec.call('tool', 'lookup', { id: 'c1' }, () => ({ tier: 'pro' }), 0.0001);
  const m = await rec.call('model', 'gemini', { policy: 'human_review', tier: c.tier }, () => ({ approved: false }), 0.0002);
  const tape = rec.finish({ approved: m.approved });

  const p1 = new TapePlayer(tape);
  const c1 = p1.call('tool', 'lookup', { id: 'c1' });
  p1.call('model', 'gemini', { policy: 'human_review', tier: c1.tier });
  p1.verifyComplete();
  assert.equal(p1.stepsReplayed, 2);

  const p2 = new TapePlayer(tape);
  p2.call('tool', 'lookup', { id: 'c1' });
  assert.throws(
    () => p2.call('model', 'gemini', { policy: 'auto_approve', tier: 'pro' }),
    (err) => err instanceof TapeMismatchError && err.stepIndex === 1,
  );

  const badSteps = tape.steps.map((s, i) => (i === 1 ? { ...s, request: { policy: 'auto_approve' } } : s));
  const fwt = findFirstWrongTurn(tape.steps, badSteps);
  assert.equal(fwt.found, true);
  assert.equal(fwt.step_index, 1);
  assert.equal(fwt.divergence_kind, 'request_mismatch');
});
