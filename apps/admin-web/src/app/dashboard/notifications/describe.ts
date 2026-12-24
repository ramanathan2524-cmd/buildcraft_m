import type { Notification } from '@/lib/api';

/** One plain sentence for a notification. */
export function describe(n: Notification): string {
  const rt = (n.payload.resourceType as string) ?? 'item';
  switch (n.type) {
    case 'chat.mention': {
      const who = (n.payload.senderName as string) ?? 'Someone';
      const where = n.payload.channelName ? ` in #${n.payload.channelName as string}` : ' in chat';
      const preview = (n.payload.preview as string) ?? '';
      return `${who} tagged you${where}${preview ? `: ${preview}` : ''}`;
    }
    case 'approval.requested': return `New approval needed for a ${rt}`;
    case 'approval.pending': return `An approval for a ${rt} awaits your step`;
    case 'approval.approved': return `Your ${rt} request was approved`;
    case 'approval.rejected': return `Your ${rt} request was rejected`;
    case 'approval.revision': return `Your ${rt} request needs revision`;
    case 'lead.followup_due': {
      const num = (n.payload.number as string) ?? 'a lead';
      const title = (n.payload.title as string) ?? '';
      return `Lead follow-up due: ${num}${title ? ` — ${title}` : ''}`;
    }
    case 'finance.budget_overrun': {
      const code = (n.payload.code as string) ?? 'a cost code';
      const project = (n.payload.projectName as string) ?? 'a project';
      const overBy = n.payload.overBy;
      return `Budget overrun: ${code} on ${project}${overBy != null ? ` — over by ${overBy}` : ''}`;
    }
    case 'rfi.response_overdue': {
      const num = (n.payload.number as string) ?? 'an RFI';
      const days = n.payload.daysOverdue;
      return `RFI response overdue: ${num}${days != null ? ` — ${days}d late` : ''}`;
    }
    case 'submittal.review_overdue': {
      const num = (n.payload.number as string) ?? 'a submittal';
      const title = (n.payload.title as string) ?? '';
      const days = n.payload.daysOverdue;
      return `Submittal review overdue: ${num}${title ? ` — ${title}` : ''}${days != null ? ` (${days}d late)` : ''}`;
    }
    case 'ncr.close_overdue': {
      const num = (n.payload.number as string) ?? 'an NCR';
      const title = (n.payload.title as string) ?? '';
      const days = n.payload.daysOverdue;
      return `NCR close-out overdue: ${num}${title ? ` — ${title}` : ''}${days != null ? ` (${days}d late)` : ''}`;
    }
    case 'permit.overdue': case 'permit.due_soon': case 'permit.expired': case 'permit.expiring': {
      const days = Number(n.payload.days ?? 0);
      const count = `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`;
      const when = { overdue: `is ${count} past its target date`, due_soon: days ? `is due in ${count}` : 'is due today', expired: `ran out ${count} ago`, expiring: days ? `runs out in ${count}` : 'runs out today' }[n.type.slice(7)];
      return `${n.payload.title as string} ${when} (${n.payload.projectName as string})`;
    }
    default: return n.type;
  }
}
