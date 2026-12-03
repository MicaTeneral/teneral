import { join } from 'node:path';
import { kimiSignedIn } from '../body/driver-kimi';
import { program } from '../body/path';
import type { JournalEvent } from './journal';
import { withdrawn } from './owned';

export const OBSERVATION = 'quota.observation.v1';
export const DECISION = 'quota.decision.v1';

/** Check local configuration only. Calling the driver's ready() could initiate a status check. */
export function kimiConfigured(): boolean {
  const auth = process.env.TENERAL_AUTH;
  return !!auth && kimiSignedIn(join(auth, 'agents', 'kimi')) && program('kimi') !== null;
}

/** Only a fresh observation of exhaustion calls for a choice about work to defer. */
export function quotaView(events: JournalEvent[], now: number) {
  const gone = withdrawn(events);
  const observation = events.findLast(e => e.type === 'note' && e.kind === OBSERVATION && !gone.has(e.id));
  const data = (observation?.type === 'note' ? observation.data : null) as {
    provider?: string; status?: string; observed?: number; expires?: number;
  } | null;
  if (!observation || data?.provider !== 'kimi') return { text: '', pending: false };

  const { status, observed, expires } = data;
  const valid = typeof observed === 'number' && Number.isSafeInteger(observed) && observed <= now
    && typeof expires === 'number' && Number.isSafeInteger(expires) && expires > observed;
  const state = !valid || !['available', 'exhausted', 'unavailable'].includes(status ?? '') ? 'unknown'
    : now >= expires ? 'stale' : status;
  const text = `Kimi worker quota: ${state}. Account reset unknown.`;
  if (state !== 'exhausted') return { text, pending: false };

  const key = observation.id;
  const decision = events.findLast(e => e.type === 'note' && e.kind === DECISION && !gone.has(e.id)
    && (e.data as { key?: string } | null)?.key === key);
  const prior = decision?.type === 'note' ? (decision.data as { choice?: string }).choice : undefined;
  const pending = prior !== 'defer' && prior !== 'offline';
  return { key, text: text + (pending ? ' Add one line: Quota choice: defer or offline.' : ` Recorded choice: ${prior}.`), pending };
}
