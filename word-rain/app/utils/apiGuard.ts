/**
 * Circuit breaker for the AppSync API (audit 1.8, the "kill switch").
 *
 * When the monthly bill passes its limit, an AWS Budgets action attaches a
 * Deny appsync:GraphQL policy to the identity pool's roles (DEPLOY.md). Every
 * call from a student's device then fails with HTTP 401/403. Without this
 * guard the pages would keep polling and retrying, which is exactly what
 * must not cost anything. After TRIP_AFTER such answers in a row within
 * WINDOW_MS (no success in between), the guard trips: the app shows
 * "Word Rain đang tạm bảo trì" and further AppSync requests are answered on
 * the device, without touching the network, until the user asks to retry.
 * A field-level "Unauthorized" comes back as HTTP 200 and does not count.
 *
 * Only requests signed for the identity pool (IAM, SigV4) count: the kill
 * switch acts on those roles only. A teacher's call (authMode 'userPool',
 * a Cognito JWT) answered with 401 means their session has run out, not that
 * the API is down: that one sends them to sign in again (watchApi below).
 */
export const TRIP_AFTER = 3;
export const WINDOW_MS = 60_000;

export interface ApiGuard {
  /** a response from AppSync came back with this HTTP status */
  record(status: number, now?: number): void;
  readonly tripped: boolean;
  /** "Thử lại": forget the failures */
  reset(): void;
}

export function createApiGuard(onTrip: () => void = () => {}): ApiGuard {
  let failures: number[] = [];
  let tripped = false;
  return {
    record(status: number, now = Date.now()) {
      if (tripped) return;
      if (status === 401 || status === 403) {
        failures = failures.filter((t) => now - t < WINDOW_MS).concat(now);
        if (failures.length >= TRIP_AFTER) {
          tripped = true;
          onTrip();
        }
      } else if (status >= 200 && status < 300) failures = [];
    },
    get tripped() {
      return tripped;
    },
    reset() {
      failures = [];
      tripped = false;
    },
  };
}

/** Is this request for the GraphQL API (not Cognito, not the site)? */
export const isAppSyncUrl = (url: string) => /\.appsync-api\.[a-z0-9-]+\.amazonaws\.com\//.test(url);

/**
 * How a request to AppSync is authorized, from its Authorization header:
 * 'iam' = SigV4 (identity pool: students, editors' game calls), 'userPool' =
 * a Cognito token (teachers, admins, lesson mutations), 'other' = API key or none.
 */
export type RequestAuth = 'iam' | 'userPool' | 'other';

export function requestAuthKind(input: RequestInfo | URL, init?: RequestInit): RequestAuth {
  const auth = headerOf(init?.headers, 'authorization') ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers.get('authorization') : null);
  if (!auth) return 'other';
  return auth.startsWith('AWS4-HMAC-SHA256') ? 'iam' : 'userPool';
}

function headerOf(headers: HeadersInit | undefined, name: string): string | null {
  if (!headers) return null;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) return headers.get(name);
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  const hit = entries.find(([k]) => k.toLowerCase() === name);
  return hit ? String(hit[1]) : null;
}

/**
 * What to do with one AppSync answer: IAM answers feed the kill switch;
 * a user pool 401 (token no longer accepted) means the session has expired.
 * A user pool 403 is a refusal of that one call (rights), not an expiry.
 */
export function watchApi(guard: ApiGuard, onSessionExpired: () => void) {
  return (kind: RequestAuth, status: number, now?: number) => {
    if (kind === 'iam') guard.record(status, now);
    else if (kind === 'userPool' && status === 401) onSessionExpired();
  };
}

/**
 * Amplify's "auth" Hub event when a token refresh fails. Only failures that
 * make Amplify drop the tokens (the refresh token is no good any more) are an
 * expired session; a network blip or rate limit is not.
 */
const EXPIRED_REFRESH = ['NotAuthorizedException', 'TokenRevokedException', 'UserNotFoundException', 'PasswordResetRequiredException', 'RefreshTokenReuseException'];
export function isSessionExpiredEvent(payload: { event?: string; data?: unknown } | undefined): boolean {
  if (payload?.event !== 'tokenRefresh_failure') return false;
  const name = (payload.data as { error?: { name?: unknown } } | undefined)?.error?.name;
  return typeof name === 'string' && EXPIRED_REFRESH.some((n) => name.startsWith(n));
}

// ---------- answers the guards give on purpose (amplify/data/guards/modelGuard.js) ----------

/** errorType ClockSkew: a time this device sent is too far from the server's */
export const CLOCK_SKEW_TEXT = 'Giờ trên máy bạn đang lệch, hãy bật giờ tự động.';
/** errorType AppOutdated: a call only an older version of the app makes */
export const APP_OUTDATED_TEXT = 'Có bản cập nhật, bấm để tải lại.';

interface GqlError {
  message?: string;
  errorType?: string;
  errorInfo?: { serverNow?: unknown } | null;
}

/**
 * What a GraphQL answer says about this device: its clock is off (with the
 * server's time when given), or the app is out of date.
 */
export function inspectApiErrors(body: unknown): { clockSkew: boolean; serverNow: number | null; outdated: boolean } {
  const errors = (body as { errors?: unknown })?.errors;
  const list: GqlError[] = Array.isArray(errors) ? errors : [];
  const skew = list.find((e) => e?.errorType === 'ClockSkew');
  const at = skew?.errorInfo?.serverNow;
  return {
    clockSkew: !!skew,
    serverNow: typeof at === 'number' && Number.isFinite(at) ? at : null,
    outdated: list.some((e) => e?.errorType === 'AppOutdated'),
  };
}

/** An error (thrown by Amplify, or re-thrown with only its message) is the ClockSkew answer. */
export function isClockSkewError(e: unknown): boolean {
  if (inspectApiErrors(e).clockSkew) return true;
  const msg = (e as Error)?.message;
  return typeof msg === 'string' && msg.includes(CLOCK_SKEW_TEXT);
}

/** An error is the AppOutdated answer. */
export function isAppOutdatedError(e: unknown): boolean {
  if (inspectApiErrors(e).outdated) return true;
  const msg = (e as Error)?.message;
  return typeof msg === 'string' && msg.includes(APP_OUTDATED_TEXT);
}

/** What a blocked request gets instead of going out: a GraphQL error, so callers fail fast and quietly. */
export function blockedResponse(): Response {
  return new Response(JSON.stringify({ errors: [{ errorType: 'Maintenance', message: 'Word Rain đang tạm bảo trì' }] }), {
    status: 503,
    headers: { 'content-type': 'application/json' },
  });
}
