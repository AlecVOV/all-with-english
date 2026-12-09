import { describe, expect, it, vi } from 'vitest';
import { newRecordId, runInBatches, type MutationResult } from '../app/utils/mutationBatch';

const noSleep = vi.fn(async () => {});
const ok: MutationResult = { data: { id: 'x' } };
const throttled: MutationResult = {
  data: null,
  errors: [{ message: 'Rate exceeded', errorType: 'Throttling' }],
};

describe('runInBatches', () => {
  it('retries throttling with growing backoff, then succeeds', async () => {
    const sleeps: number[] = [];
    const op = vi.fn().mockResolvedValueOnce(throttled).mockResolvedValueOnce(throttled).mockResolvedValue(ok);

    const out = await runInBatches(['a'], op, { baseDelayMs: 100, sleep: async (ms) => void sleeps.push(ms) });

    expect(out.failed).toEqual([]);
    expect(op).toHaveBeenCalledTimes(3);
    expect(sleeps[0]).toBeGreaterThanOrEqual(100);
    expect(sleeps[1]).toBeGreaterThanOrEqual(200);
  });

  it('retries a thrown network error', async () => {
    const op = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(ok);
    const out = await runInBatches(['a'], op, { sleep: noSleep });
    expect(out.succeeded).toEqual(['a']);
  });

  it('gives up after maxAttempts', async () => {
    const op = vi.fn().mockResolvedValue(throttled);
    const out = await runInBatches(['a'], op, { maxAttempts: 3, sleep: noSleep });
    expect(op).toHaveBeenCalledTimes(3);
    expect(out.failed).toEqual([{ item: 'a', error: 'Rate exceeded' }]);
  });

  it('does not retry a validation error', async () => {
    const op = vi.fn().mockResolvedValue({ data: null, errors: [{ message: 'Variable input is invalid' }] });
    const out = await runInBatches(['a'], op, { sleep: noSleep });
    expect(op).toHaveBeenCalledTimes(1);
    expect(out.failed).toHaveLength(1);
  });

  it('counts a result with neither data nor errors as a failure', async () => {
    const out = await runInBatches(['a'], async () => ({ data: null }), { sleep: noSleep });
    expect(out.failed).toHaveLength(1);
  });

  it('counts "conditional request failed" as already done', async () => {
    const op = vi.fn().mockResolvedValue({
      data: null,
      errors: [{ message: 'The conditional request failed', errorType: 'DynamoDB:ConditionalCheckFailedException' }],
    });
    const out = await runInBatches(['a'], op, { sleep: noSleep });
    expect(out.succeeded).toEqual(['a']);
  });

  it('never has more than batchSize requests in flight', async () => {
    let inFlight = 0;
    let max = 0;
    const op = async () => {
      inFlight++;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      return ok;
    };
    const items = Array.from({ length: 37 }, (_, i) => i);
    const out = await runInBatches(items, op, { batchSize: 10 });
    expect(out.succeeded).toHaveLength(37);
    expect(max).toBe(10);
  });
});

describe('newRecordId', () => {
  it('returns distinct v4 UUIDs', () => {
    const ids = new Set(Array.from({ length: 100 }, newRecordId));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
