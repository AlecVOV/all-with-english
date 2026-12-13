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

/** What a blocked request gets instead of going out: a GraphQL error, so callers fail fast and quietly. */
export function blockedResponse(): Response {
  return new Response(JSON.stringify({ errors: [{ errorType: 'Maintenance', message: 'Word Rain đang tạm bảo trì' }] }), {
    status: 503,
    headers: { 'content-type': 'application/json' },
  });
}
