export function toNumber(value: unknown): number {
  return Number(value ?? 0) || 0;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
