import { Hub } from 'aws-amplify/utils';

/**
 * Is the realtime (WebSocket) connection to AppSync up? Amplify reports its
 * state on the "api" Hub channel. While it is, the watchers' safety-net poll
 * can be slow (useBattle: 30 s); while it is not known to be up, it stays
 * at 8 s, and a failed subscription switches to the fast fallback poll.
 */
let connected = false;
let started = false;
const listeners = new Set<() => void>();

export function isLiveConnected(): boolean {
  return connected;
}

/** Amplify's ConnectionState: only "Connected" counts as up */
export function setLiveState(state: unknown) {
  const now = state === 'Connected';
  if (now === connected) return;
  connected = now;
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  try {
    Hub.listen('api', ({ payload }) => {
      if (payload?.event === 'ConnectionStateChange') setLiveState((payload.data as { connectionState?: unknown } | undefined)?.connectionState);
    });
  } catch {
    // no Hub (tests): stays "not connected", the 8 s poll
  }
}

/** Call `cb` whenever the state flips; returns the way to stop. */
export function onLiveChange(cb: () => void): () => void {
  start();
  listeners.add(cb);
  return () => listeners.delete(cb);
}
