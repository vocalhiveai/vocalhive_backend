export function toNumber(value: unknown): number {
  return Number(value ?? 0) || 0;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function pageMeta(total: number, page: number, pageSize: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export function isoText(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function dateText(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}
