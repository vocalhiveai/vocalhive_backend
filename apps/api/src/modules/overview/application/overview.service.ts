import { Injectable } from '@nestjs/common';
import type { AnalyticsOverview, AnalyticsQuery, DashboardOverview } from '@vocalhive/contracts';
import { KernelError } from '../../../platform/domain/errors.js';
import { OverviewRepository } from '../infrastructure/overview.repository.js';

const DAY_MS = 86_400_000;
const MAX_RANGE_DAYS = 366;

function parseUtcDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

@Injectable()
export class OverviewService {
  constructor(private readonly repository: OverviewRepository) {}

  dashboard(): Promise<DashboardOverview> {
    return this.repository.dashboard();
  }

  analytics(query: AnalyticsQuery): Promise<AnalyticsOverview> {
    const today = startOfUtcDay(new Date());
    const to = query.to ? parseUtcDate(query.to) : today;
    const from = query.from ? parseUtcDate(query.from) : new Date(to.getTime() - 29 * DAY_MS);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new KernelError('VALIDATION_ERROR', 'Use a valid date range in YYYY-MM-DD format', 400);
    }
    if (from.getTime() > to.getTime()) {
      throw new KernelError('VALIDATION_ERROR', 'The start date must be on or before the end date', 400);
    }
    const days = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) {
      throw new KernelError('VALIDATION_ERROR', `The date range cannot be longer than ${MAX_RANGE_DAYS} days`, 400);
    }
    return this.repository.analytics(from, to, query.compare !== 'false');
  }
}
