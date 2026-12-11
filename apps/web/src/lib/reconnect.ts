export const RECONNECT_NOTICE_MS = 4000;

export function reconnected(previousOffline: boolean, offline: boolean): boolean {
  return previousOffline && !offline;
}
