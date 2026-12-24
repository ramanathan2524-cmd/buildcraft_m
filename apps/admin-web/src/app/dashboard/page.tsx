'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  getApprovalInbox, getPortfolioActionItems, listMyTasks, listNotifications,
  type ApprovalInboxItem, type Notification, type PortfolioActionItems, type Task,
} from '@/lib/api';
import { useOrg } from './OrgProvider';
import { describe } from './notifications/describe';
import './today.css';

/** The most common jobs, said the way people say them. Shown only to those who can do them. */
const JOBS: { href: string; label: string; hint: string; needs: string }[] = [
  { href: 'building', label: 'Work out a building’s cost', hint: 'Cost, rules and monthly money', needs: 'estimate:read' },
  { href: 'permits', label: 'Check permits', hint: 'Papers, dates and fees', needs: 'drawing:create' },
  { href: 'land', label: 'Find a plot', hint: 'Owner, patta and guideline value', needs: 'land:read' },
  { href: 'reports', label: 'Write today’s site report', hint: 'Work done, people and weather', needs: 'report:create' },
  { href: 'issues', label: 'Report a problem', hint: 'Anything wrong on site', needs: 'issue:create' },
  { href: 'procurement', label: 'Ask for materials', hint: 'Requests and orders', needs: 'mr:create' },
  { href: 'drawings', label: 'Open drawings', hint: 'Latest approved versions', needs: 'drawing:read' },
  { href: 'chat', label: 'Message the team', hint: 'Text, files and voice', needs: 'chat:read' },
];
const MOST_JOBS = 6;
const MOST_WAITING = 8;
const DONE = ['done', 'verified', 'cancelled'];

interface Waiting { key: string; href: string; title: string; detail: string; days: number | null }
interface Day { tasks: Task[]; approvals: ApprovalInboxItem[]; news: Notification[]; projects: PortfolioActionItems['byProject']; failed: boolean }

/** Whole days from today in the person's own time zone. Negative when late. */
function daysUntil(at: string): number {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((midnight(new Date(at)) - midnight(new Date())) / 86400000);
}
function dueText(days: number | null): string {
  if (days == null) return 'No date';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return days < 0 ? `${-days} day${days === -1 ? '' : 's'} late` : `In ${days} days`;
}

export default function TodayPage() {
  const { activeOrg, loading, error, permissions, permissionsLoading } = useOrg();
  const orgId = activeOrg?.id;
  const [day, setDay] = useState<Day | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!orgId || permissionsLoading) return;
    const may = (key: string) => !permissions || permissions.includes(key);
    let live = true;
    let failed = false;
    // One part failing must not hide the others.
    const part = <T,>(allowed: boolean, load: () => Promise<T[]>): Promise<T[]> =>
      (allowed ? load().catch(() => { failed = true; return []; }) : Promise.resolve([]));
    setDay(null);
    Promise.all([
      part(may('task:read'), () => listMyTasks(orgId)),
      part(may('approval:read'), () => getApprovalInbox(orgId)),
      part(true, () => listNotifications(orgId)),
      part(may('portfolio:read'), async () => (await getPortfolioActionItems(orgId)).byProject),
    ]).then(([tasks, approvals, news, projects]) => { if (live) setDay({ tasks, approvals, news, projects, failed }); });
    return () => { live = false; };
  }, [orgId, permissions, permissionsLoading, attempt]);

  if (loading) return <p className="bc-muted">Loading…</p>;
  if (error) return <p className="bc-error">{error}</p>;
  if (!activeOrg) {
    return (
      <section>
        <h1>Today</h1>
        <div className="bc-card"><p>You are signed in, but you are not in a company yet. Ask the owner to invite you.</p></div>
      </section>
    );
  }

  const waiting: Waiting[] = day ? [
    ...day.approvals.map(({ request: r }) => ({
      key: r.id, href: '/dashboard/approvals', title: `Approve ${/^[aeiou]/.test(r.resource_type) ? 'an' : 'a'} ${r.resource_type.replaceAll('_', ' ')}`,
      detail: r.amount ? `₹${Math.round(Number(r.amount)).toLocaleString('en-IN')}` : 'Someone is waiting for your answer', days: 0,
    })),
    ...day.tasks.filter((t) => !DONE.includes(t.status)).map((t) => ({
      key: t.id, href: '/dashboard/tasks', title: t.title,
      detail: t.status === 'blocked' ? 'Task, blocked' : t.status === 'in_progress' ? 'Task, started' : 'Task', days: t.due_at ? daysUntil(t.due_at) : null,
    })),
  ].sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999)) : [];
  const late = waiting.filter((w) => w.days != null && w.days < 0).length;
  const news = day?.news.filter((n) => !n.read_at) ?? [];
  const behind = day?.projects.filter((p) => p.overdue > 0) ?? [];
  const jobs = JOBS.filter((j) => !permissionsLoading && (!permissions || permissions.includes(j.needs))).slice(0, MOST_JOBS);

  return (
    <section className="today">
      <p className="today-date">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} · {activeOrg.name}</p>
      <h1>{!day || (day.failed && waiting.length === 0) ? 'Today' : waiting.length === 0 ? 'Nothing is waiting for you' : `${waiting.length} thing${waiting.length === 1 ? '' : 's'} waiting for you${late ? `, ${late} late` : ''}`}</h1>
      {day?.failed && <p className="bc-error" role="alert">Some of this page could not load. <button className="today-link" onClick={() => setAttempt(attempt + 1)}>Try again</button></p>}

      {!day && <p className="bc-muted">Loading your day…</p>}
      {waiting.length > 0 && (
        <ul className="bc-card today-list">
          {waiting.slice(0, MOST_WAITING).map((w) => (
            <li key={w.key}><Link href={w.href}>
              <span><strong>{w.title}</strong><small>{w.detail}</small></span>
              <em className={w.days == null ? 'none' : w.days < 0 ? 'late' : w.days <= 1 ? 'soon' : undefined}>{dueText(w.days)}</em>
            </Link></li>
          ))}
          {waiting.length > MOST_WAITING && <li className="today-more"><Link href="/dashboard/tasks">See all tasks</Link></li>}
        </ul>
      )}

      {jobs.length > 0 && (
        <>
          <h2>What do you want to do?</h2>
          <div className="today-jobs">
            {jobs.map((j) => <Link key={j.href} href={`/dashboard/${j.href}`}><strong>{j.label}</strong><small>{j.hint}</small></Link>)}
          </div>
        </>
      )}

      <div className="today-pair">
        {news.length > 0 && (
          <div>
            <h2>New since you last looked</h2>
            <ul className="today-plain">{news.slice(0, 5).map((n) => <li key={n.id}>{describe(n)}</li>)}</ul>
            <Link href="/dashboard/notifications">See all {news.length}</Link>
          </div>
        )}
        {behind.length > 0 && (
          <div>
            <h2>Projects with late answers</h2>
            <ul className="today-plain">{behind.slice(0, 5).map((p) => <li key={p.projectId}><span>{p.projectName}</span><b>{p.overdue} late</b></li>)}</ul>
            <Link href="/dashboard/portfolio">See all projects</Link>
          </div>
        )}
      </div>
    </section>
  );
}
