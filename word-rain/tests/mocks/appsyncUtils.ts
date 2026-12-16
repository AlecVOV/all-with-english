/** Stand-in for @aws-appsync/utils (only exists inside AppSync) so the lesson resolvers run in Vitest. */
export class AppSyncError extends Error {
  constructor(
    message: string,
    public type?: string,
    public data?: unknown,
    public info?: unknown,
  ) {
    super(message);
  }
}
let ids = 0;
export const util = {
  error(message: string, type?: string, data?: unknown, info?: unknown): never {
    throw new AppSyncError(message, type, data, info);
  },
  unauthorized(): never {
    throw new AppSyncError('Unauthorized', 'Unauthorized');
  },
  autoId: () => `rev-${++ids}`,
  /** like AppSync's: application/x-www-form-urlencoded (each UTF-8 byte outside a–z0–9 and a few marks as %XX) */
  urlEncode: (s: string) => encodeURIComponent(s).replace(/%20/g, '+'),
  time: {
    nowISO8601: () => NOW_ISO,
    nowEpochSeconds: () => Math.floor(Date.parse(NOW_ISO) / 1000),
    nowEpochMilliSeconds: () => Date.parse(NOW_ISO),
    /** only the format the resolvers use: yyyyMMddHH (UTC) */
    nowFormatted: (_format: string, _zone?: string) => NOW_ISO.slice(0, 13).replace(/[-T]/g, ''),
    parseISO8601ToEpochMilliSeconds: (iso: string) => Date.parse(iso),
    epochMilliSecondsToISO8601: (ms: number) => new Date(ms).toISOString(),
  },
  dynamodb: { toMapValues: <T>(v: T): T => v },
  transform: { toSubscriptionFilter: <T>(v: T): T => v },
};

/** the fixed "now" of every resolver test */
export const NOW_ISO = '2026-12-13T08:00:00.000Z';

/** subscription filters set by a resolver (extensions.setSubscriptionFilter), for the tests to read */
export const extensions = {
  filters: [] as unknown[],
  setSubscriptionFilter(f: unknown) {
    extensions.filters.push(f);
  },
};
