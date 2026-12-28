export function toNumber(value: unknown): number {
  return Number(value ?? 0) || 0;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function maskSecret(secretRef: string | null): string | null {
  if (!secretRef) return null;
  const raw = secretRef.split('/').pop() ?? secretRef;
  const tail = raw.slice(-4);
  return `••••${tail}`;
}

export function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
