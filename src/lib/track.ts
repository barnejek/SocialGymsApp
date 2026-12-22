// Anonymous funnel counts (mirror of the web lib/track.ts). Nothing is stored on
// the phone, there is no user or device id, and nothing typed or said is sent.
//
// Only the consumer app counts anything. Child and educator modes never do:
// counting stays off until AuthProvider says otherwise.

import { situationForTopic } from './share';
import { envSupabaseAnonKey, envSupabaseUrl } from './supabaseStorage';
import type { TopicId } from './topics';

export type FunnelEvent =
  | 'visit' | 'quick_open' | 'quick_started' | 'quick_first_line' | 'quick_done' | 'quick_to_full'
  | 'preflight' | 'mic_blocked' | 'session_started' | 'session_left' | 'session_done'
  | 'shared' | 'reminder_added';

/** Lives as long as the app is open. Not a security token, so Math.random is fine. */
const visit = 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

let on = false;
let visited = false;

export const setTracking = (allowed: boolean): void => {
  on = allowed && !__DEV__;
  if (on && !visited) { visited = true; track('visit'); }
};

export const track = (event: FunnelEvent, situationSlug?: string | null): void => {
  if (!on || !envSupabaseUrl || !envSupabaseAnonKey) return;
  fetch(`${envSupabaseUrl}/rest/v1/rpc/track_event`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: envSupabaseAnonKey,
      Authorization: `Bearer ${envSupabaseAnonKey}`,
    },
    body: JSON.stringify({
      p_visit: visit, p_app: 'mobile', p_event: event,
      p_situation: situationSlug ?? null, p_source: null, p_device: 'phone',
    }),
  }).catch(() => {}); // counting must never break the app
};

/** Public situations go by their slug, a speech or an own situation by its kind, dating by nothing at all. */
export const topicTag = (id: TopicId | null | undefined): string | null =>
  !id ? null : situationForTopic(id)?.slug ?? (id === 'custom' ? 'own' : id === 'speech' ? 'speech' : null);
