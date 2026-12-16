import { describe, it, expect } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { ScheduledJobsService } from '../scheduled-jobs.service';
import { DbService } from '../../../db/db.service';
import { MaintenanceService } from '../../maintenance/maintenance.service';
import { AlertsService } from '../../portfolio/alerts.service';
import { WebhooksService } from '../../webhooks/webhooks.service';
import { RetentionService } from '../../retention/retention.service';
import { ReportsService } from '../../reports/reports.service';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service';

const CTX = { orgId: 'org1', userId: 'u1' };

interface RunLog { kind: string; status: string; detail: string | null; error: string | null }

/** Fake db: the claim UPDATE returns `claimed`; run-log inserts are recorded. */
function fakeDb(claimed: { id: string; kind: string }[], log: RunLog[]) {
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('returning id, kind')) return { rows: claimed };
      if (sql.includes('insert into scheduled_job_runs')) {
        log.push({ kind: params[1] as string, status: params[2] as string, detail: params[3] as string | null, error: params[4] as string | null });
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  return { withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client) } as unknown as DbService;
}

const maintenance = (impl: () => Promise<{ created: unknown[] }>) => ({ run: impl }) as unknown as MaintenanceService;
const alerts = (impl: () => Promise<Record<string, unknown>>) => ({ run: impl }) as unknown as AlertsService;
const webhooks = () =>
  ({ dispatch: async () => ({ fannedOut: 0, attempted: 0, succeeded: 0, failed: 0, exhausted: 0 }) }) as unknown as WebhooksService;
const retention = () =>
  ({ run: async () => ({ apiKeyUsage: 0, webhookDeliveries: 0, jobRuns: 0 }) }) as unknown as RetentionService;
const reports = (impl?: () => Promise<{ id: string; payload: { headline: { attentionItems: number } } }>) =>
  ({ capture: impl ?? (async () => ({ id: 'snap1', payload: { headline: { attentionItems: 0 } } })) }) as unknown as ReportsService;
const subscriptions = (impl?: () => Promise<{ renewed: boolean; invoiceNumber?: string | null; reason?: string }>) =>
  ({ autoRenew: impl ?? (async () => ({ renewed: false, reason: 'not yet due' })) }) as unknown as SubscriptionsService;

describe('ScheduledJobsService.tick', () => {
  it('dispatches each claimed job to its handler and logs success', async () => {
    const log: RunLog[] = [];
    const db = fakeDb([{ id: 'j1', kind: 'ppm_run' }, { id: 'j2', kind: 'portfolio_alerts' }], log);
    const svc = new ScheduledJobsService(
      db,
      maintenance(async () => ({ created: [{}, {}, {}] })),
      alerts(async () => ({ notificationsCreated: 4 })),
      webhooks(),
      retention(),
      reports(),
      subscriptions(),
    );
    const out = await svc.tick(CTX);

    expect(out.ran).toBe(2);
    const ppm = out.results.find((r) => r.kind === 'ppm_run')!;
    expect(ppm.status).toBe('success');
    expect(ppm.detail).toEqual({ created: 3 }); // summarised, not the raw array
    const al = out.results.find((r) => r.kind === 'portfolio_alerts')!;
    expect(al.detail).toEqual({ notificationsCreated: 4 });

    expect(log).toHaveLength(2);
    expect(log.every((l) => l.status === 'success')).toBe(true);
  });

  it('captures a handler failure as an error run without aborting the tick', async () => {
    const log: RunLog[] = [];
    const db = fakeDb([{ id: 'j1', kind: 'ppm_run' }, { id: 'j2', kind: 'portfolio_alerts' }], log);
    const svc = new ScheduledJobsService(
      db,
      maintenance(async () => { throw new Error('ppm boom'); }),
      alerts(async () => ({ notificationsCreated: 0 })),
      webhooks(),
      retention(),
      reports(),
      subscriptions(),
    );
    const out = await svc.tick(CTX);

    expect(out.ran).toBe(2);
    const ppm = out.results.find((r) => r.kind === 'ppm_run')!;
    expect(ppm.status).toBe('error');
    expect(ppm.error).toBe('ppm boom');
    const al = out.results.find((r) => r.kind === 'portfolio_alerts')!;
    expect(al.status).toBe('success'); // the second job still ran

    const errLog = log.find((l) => l.kind === 'ppm_run')!;
    expect(errLog.status).toBe('error');
    expect(errLog.error).toBe('ppm boom');
  });

  it('dispatches a report_snapshot job to the reports service and summarises it', async () => {
    const log: RunLog[] = [];
    const db = fakeDb([{ id: 'j1', kind: 'report_snapshot' }], log);
    const svc = new ScheduledJobsService(
      db,
      maintenance(async () => ({ created: [] })),
      alerts(async () => ({})),
      webhooks(),
      retention(),
      reports(async () => ({ id: 'snapX', payload: { headline: { attentionItems: 7 } } })),
      subscriptions(),
    );
    const out = await svc.tick(CTX);
    expect(out.ran).toBe(1);
    expect(out.results[0].detail).toEqual({ snapshotId: 'snapX', attentionItems: 7 });
    expect(log[0].status).toBe('success');
  });

  it('dispatches a subscription_billing job to autoRenew and summarises it', async () => {
    const log: RunLog[] = [];
    const db = fakeDb([{ id: 'j1', kind: 'subscription_billing' }], log);
    const svc = new ScheduledJobsService(
      db,
      maintenance(async () => ({ created: [] })),
      alerts(async () => ({})),
      webhooks(),
      retention(),
      reports(),
      subscriptions(async () => ({ renewed: true, invoiceNumber: 'INV-00002' })),
    );
    const out = await svc.tick(CTX);
    expect(out.ran).toBe(1);
    expect(out.results[0].detail).toEqual({ renewed: true, invoiceNumber: 'INV-00002' });
    expect(log[0].status).toBe('success');
  });

  it('does nothing when no jobs are due', async () => {
    const log: RunLog[] = [];
    const svc = new ScheduledJobsService(fakeDb([], log), maintenance(async () => ({ created: [] })), alerts(async () => ({})), webhooks(), retention(), reports(), subscriptions());
    const out = await svc.tick(CTX);
    expect(out.ran).toBe(0);
    expect(log).toHaveLength(0);
  });

  it('refuses when there is no active organization', async () => {
    const svc = new ScheduledJobsService(fakeDb([], []), maintenance(async () => ({ created: [] })), alerts(async () => ({})), webhooks(), retention(), reports(), subscriptions());
    await expect(svc.tick({ orgId: null, userId: 'u1' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
