import { z } from 'zod';

/** Socket.IO /admin namespace (build.md section 9.5). */
export const REALTIME_NAMESPACE = '/admin';

/** Redis pub/sub channel used by the worker (and API) to publish events to the gateway. */
export const REALTIME_REDIS_CHANNEL = 'vocalhive:realtime:events';

/** Rooms an admin may join. Each room requires one permission key. */
export const realtimeRoomPermissions = {
  'overview:events': 'overview.dashboard.view',
  'finance:events': 'finance.wallets.view',
  'live:events': 'engagement.livestreams.view',
  'support:events': 'operations.support.view',
} as const;

export type RealtimeRoom = keyof typeof realtimeRoomPermissions;

export const realtimeRooms = Object.keys(realtimeRoomPermissions) as RealtimeRoom[];

/** Allowed event names in section 9.5. Never send PII in payloads. */
export const realtimeEvents = [
  'overview.event',
  'wallet.updated',
  'withdrawal.updated',
  'generation.updated',
  'livestream.viewers',
  'ticket.updated',
  'dispute.updated',
  'system.health',
] as const;

export type RealtimeEvent = (typeof realtimeEvents)[number];

export const realtimeMessageSchema = z
  .object({
    rooms: z.array(z.enum(realtimeRooms)).min(1).max(realtimeRooms.length),
    event: z.enum(realtimeEvents),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

export type RealtimeMessage = z.infer<typeof realtimeMessageSchema>;

/** Return the rooms in `requested` that the permission list allows. */
export function selectPermittedRooms(
  permissions: readonly string[],
  requested: readonly string[],
): { joined: RealtimeRoom[]; denied: string[] } {
  const granted = new Set(permissions);
  const joined: RealtimeRoom[] = [];
  const denied: string[] = [];
  for (const room of new Set(requested)) {
    const permission = (realtimeRoomPermissions as Record<string, string | undefined>)[room];
    if (permission && granted.has(permission)) joined.push(room as RealtimeRoom);
    else denied.push(room);
  }
  return { joined, denied };
}
