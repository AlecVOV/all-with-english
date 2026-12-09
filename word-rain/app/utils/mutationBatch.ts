/**
 * Run many Amplify Data mutations without flooding AppSync, and without
 * trusting them to throw: Amplify Data reports a failed mutation by resolving
 * with `{ errors }`, and only throws on network-level failures.
 */

export interface MutationError {
  message: string;
  errorType?: string;
}

export interface MutationResult {
  data?: unknown;
  errors?: readonly MutationError[] | null;
}

export interface BatchFailure<I> {
  item: I;
  error: string;
}

export interface BatchOutcome<I> {
  succeeded: I[];
  failed: BatchFailure<I>[];
}

export interface BatchOptions {
  /** Requests in flight at once. */
  batchSize?: number;
  /** Tries per item, counting the first one. */
  maxAttempts?: number;
  /** Backoff before retry n is baseDelayMs * 2^(n-1), plus jitter. */
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULTS = { batchSize: 10, maxAttempts: 4, baseDelayMs: 300 };

const RETRYABLE = /throttl|rate exceeded|too many requests|provisionedthroughputexceeded|requestlimitexceeded|serviceunavailable|internalfailure|network ?error|failed to fetch|timed? ?out/i;

/**
 * DynamoDB refused a create because the id already exists, or a delete because
 * the item is gone. Creates here always carry a fresh client-generated id and
 * deletes target a known id, so either way the state we wanted already holds —
 * typically because an earlier attempt landed but its response was lost.
 */
const ALREADY_DONE = /conditionalcheckfailed|conditional request failed/i;

function describe(e: MutationError): string {
  return `${e.errorType ?? ''} ${e.message ?? ''}`;
}

function errorsOf(thrown: unknown): MutationError[] | null {
  const errs = (thrown as { errors?: unknown })?.errors;
  return Array.isArray(errs) ? (errs as MutationError[]) : null;
}

function messageOf(thrown: unknown): string {
  const errs = errorsOf(thrown);
  if (errs?.length) return errs.map((e) => e.message).join(', ');
  return (thrown as Error)?.message ?? String(thrown);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs one mutation with retries; resolves to null on success or an error message. */
async function runWithRetry(
  op: () => Promise<MutationResult>,
  maxAttempts: number,
  baseDelayMs: number,
  sleep: (ms: number) => Promise<void>,
): Promise<string | null> {
  let lastError = 'Lỗi không xác định';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let retryable: boolean;
    try {
      const result = await op();
      const errors = result?.errors ?? [];
      if (errors.length === 0) {
        if (result?.data == null) return 'Máy chủ không trả về dữ liệu';
        return null;
      }
      if (errors.every((e) => ALREADY_DONE.test(describe(e)))) return null;
      lastError = errors.map((e) => e.message).join(', ');
      retryable = errors.some((e) => RETRYABLE.test(describe(e)));
    } catch (thrown) {
      const errs = errorsOf(thrown);
      if (errs?.length && errs.every((e) => ALREADY_DONE.test(describe(e)))) return null;
      lastError = messageOf(thrown);
      // A thrown error without GraphQL errors is a transport failure (offline,
      // timeout): the request may or may not have landed, and retrying is safe
      // because creates carry their own id and deletes are idempotent here.
      retryable = errs?.length ? errs.some((e) => RETRYABLE.test(describe(e))) : true;
    }
    if (!retryable || attempt === maxAttempts) break;
    const backoff = baseDelayMs * 2 ** (attempt - 1);
    await sleep(backoff + Math.random() * backoff * 0.3);
  }
  return lastError;
}

/** Runs `op` for every item, `batchSize` at a time, retrying throttling and network errors. */
export async function runInBatches<I>(
  items: readonly I[],
  op: (item: I) => Promise<MutationResult>,
  options: BatchOptions = {},
): Promise<BatchOutcome<I>> {
  const batchSize = options.batchSize ?? DEFAULTS.batchSize;
  const maxAttempts = options.maxAttempts ?? DEFAULTS.maxAttempts;
  const baseDelayMs = options.baseDelayMs ?? DEFAULTS.baseDelayMs;
  const sleep = options.sleep ?? defaultSleep;

  const outcome: BatchOutcome<I> = { succeeded: [], failed: [] };
  for (let start = 0; start < items.length; start += batchSize) {
    const batch = items.slice(start, start + batchSize);
    const errors = await Promise.all(
      batch.map((item) => runWithRetry(() => op(item), maxAttempts, baseDelayMs, sleep)),
    );
    batch.forEach((item, i) => {
      const error = errors[i];
      if (error === null || error === undefined) outcome.succeeded.push(item);
      else outcome.failed.push({ item, error });
    });
  }
  return outcome;
}

/** Runs one mutation with the same retry rules; throws with its message if it still fails. */
export async function runOne(op: () => Promise<MutationResult>, options: BatchOptions = {}): Promise<void> {
  const { failed } = await runInBatches([0], op, options);
  if (failed[0]) throw new Error(failed[0].error);
}

/** A fresh id for a record we are about to create, so a retried create can't make a duplicate. */
export function newRecordId(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  // randomUUID needs a secure context; dev over a LAN IP is not one.
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function summarizeFailures(failed: BatchFailure<unknown>[]): string {
  const unique = [...new Set(failed.map((f) => f.error))];
  return unique.slice(0, 3).join('; ');
}
