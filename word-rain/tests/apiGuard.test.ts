import { describe, expect, it, vi } from 'vitest';
import { blockedResponse, createApiGuard, isAppSyncUrl, isSessionExpiredEvent, requestAuthKind, TRIP_AFTER, watchApi, WINDOW_MS } from '../app/utils/apiGuard';

describe('API guard (audit 1.8, kill switch)', () => {
  it('trips after several 401/403 in a row, and only then', () => {
    const onTrip = vi.fn();
    const g = createApiGuard(onTrip);
    for (let i = 1; i < TRIP_AFTER; i++) g.record(401, i);
    expect(g.tripped).toBe(false);
    g.record(403, TRIP_AFTER);
    expect(g.tripped).toBe(true);
    expect(onTrip).toHaveBeenCalledTimes(1);
    g.record(401, TRIP_AFTER + 1);
    expect(onTrip).toHaveBeenCalledTimes(1);
  });

  it('a success in between, an old failure, or a field-level error (HTTP 200) does not count', () => {
    const g = createApiGuard();
    g.record(401, 0);
    g.record(401, 1);
    g.record(200, 2);
    g.record(401, 3);
    expect(g.tripped).toBe(false);
    const h = createApiGuard();
    h.record(401, 0);
    h.record(401, 1);
    h.record(401, WINDOW_MS + 5);
    expect(h.tripped).toBe(false);
    const k = createApiGuard();
    for (let i = 0; i < 10; i++) k.record(500, i);
    expect(k.tripped).toBe(false);
  });

  it('reset() lets requests through again', () => {
    const g = createApiGuard();
    for (let i = 0; i < TRIP_AFTER; i++) g.record(403, i);
    g.reset();
    expect(g.tripped).toBe(false);
  });

  it('only watches the GraphQL API; a blocked request is answered on the device', async () => {
    expect(isAppSyncUrl('https://abc123.appsync-api.ap-southeast-1.amazonaws.com/graphql')).toBe(true);
    expect(isAppSyncUrl('https://cognito-identity.ap-southeast-1.amazonaws.com/')).toBe(false);
    expect(isAppSyncUrl('https://word-rain.chilonthon.com/words/en-common.txt')).toBe(false);
    const r = blockedResponse();
    expect(r.status).toBe(503);
    expect((await r.json()).errors[0].message).toMatch(/bảo trì/);
  });

  it('tells an identity pool (SigV4) request from a teacher\'s token, whatever the header shape', () => {
    const url = 'https://abc.appsync-api.ap-southeast-1.amazonaws.com/graphql';
    const sig = 'AWS4-HMAC-SHA256 Credential=ASIA/20261214/ap-southeast-1/appsync/aws4_request, SignedHeaders=host, Signature=ab';
    expect(requestAuthKind(url, { headers: { authorization: sig } })).toBe('iam');
    expect(requestAuthKind(url, { headers: new Headers({ Authorization: sig }) })).toBe('iam');
    expect(requestAuthKind(url, { headers: [['Authorization', 'eyJraWQiOi.payload.sig']] })).toBe('userPool');
    expect(requestAuthKind(new Request(url, { headers: { Authorization: 'eyJ.a.b' } }))).toBe('userPool');
    expect(requestAuthKind(url, { headers: { 'x-api-key': 'da2-x' } })).toBe('other');
    expect(requestAuthKind(url)).toBe('other');
  });

  it('only identity pool answers trip the kill switch; a teacher\'s 401 is an expired session', () => {
    const expired = vi.fn();
    const g = createApiGuard();
    const observe = watchApi(g, expired);
    for (let i = 0; i < 10; i++) observe('userPool', 401, i);
    for (let i = 0; i < 10; i++) observe('userPool', 403, i);
    expect(g.tripped).toBe(false);
    expect(expired).toHaveBeenCalledTimes(10); // 401 only; the page acts once (plugin)
    for (let i = 0; i < TRIP_AFTER; i++) observe('iam', 403, 100 + i);
    expect(g.tripped).toBe(true);
    expect(expired).toHaveBeenCalledTimes(10);
  });

  it('a failed token refresh is an expired session only when Amplify drops the tokens', () => {
    const ev = (name: string) => ({ event: 'tokenRefresh_failure', data: { error: { name } } });
    expect(isSessionExpiredEvent(ev('NotAuthorizedException'))).toBe(true);
    expect(isSessionExpiredEvent(ev('TokenRevokedException'))).toBe(true);
    expect(isSessionExpiredEvent(ev('NetworkError'))).toBe(false);
    expect(isSessionExpiredEvent(ev('TooManyRequestsException'))).toBe(false);
    expect(isSessionExpiredEvent({ event: 'signedOut' })).toBe(false);
    expect(isSessionExpiredEvent(undefined)).toBe(false);
  });
});
