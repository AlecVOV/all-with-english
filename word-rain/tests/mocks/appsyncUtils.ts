/** Stand-in for @aws-appsync/utils (only exists inside AppSync) so the lesson resolvers run in Vitest. */
export class AppSyncError extends Error {
  constructor(
    message: string,
    public type?: string,
  ) {
    super(message);
  }
}
let ids = 0;
export const util = {
  error(message: string, type?: string): never {
    throw new AppSyncError(message, type);
  },
  autoId: () => `rev-${++ids}`,
  time: { nowISO8601: () => '2026-12-13T08:00:00.000Z' },
  dynamodb: { toMapValues: <T>(v: T): T => v },
};
