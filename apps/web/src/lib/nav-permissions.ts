import type { NavGroup, NavGroupId } from '@/lib/contracts';

/** Permission prefix that unlocks each sidebar group (build.md sections 5 and 8.2). */
const GROUP_PERMISSION_PREFIX: Record<NavGroupId, string> = {
  overview: 'overview.',
  finance: 'finance.',
  'people-access': 'people.',
  'content-media': 'content.',
  engagement: 'engagement.',
  operations: 'operations.',
  platform: 'platform.',
};

/** Return only the navigation groups the signed-in admin may open. */
export function filterNavigation(
  groups: readonly NavGroup[],
  permissions: readonly string[],
): readonly NavGroup[] {
  if (permissions.includes('*')) return groups;
  const modulePrefixes = new Set(permissions.map((permission) => `${permission.split('.')[0]}.`));
  return groups.filter((group) => modulePrefixes.has(GROUP_PERMISSION_PREFIX[group.id]));
}
