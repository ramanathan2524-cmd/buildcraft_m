export interface NavItem {
  href: string;
  label: string;
  /** Shown when the person has any of these. No list: everyone sees it. */
  needs?: string[];
}
export interface NavGroup { title: string; items: NavItem[] }

const item = (path: string, label: string, ...needs: string[]): NavItem => ({
  href: `/dashboard${path && `/${path}`}`, label, needs: needs.length ? needs : undefined,
});

export const NAV: NavGroup[] = [
  { title: '', items: [
    item('', 'Today'),
    item('chat', 'Chat', 'chat:read'),
    item('notifications', 'Notifications'),
    item('land', 'Land map', 'land:read'),
    item('building', 'Cost and rules', 'estimate:read'),
    item('permits', 'Permits', 'drawing:read'),
    item('vastu', 'Vastu review', 'drawing:read'),
    item('approvals', 'Approvals', 'approval:read'),
  ] },
  { title: 'Projects', items: [
    item('projects', 'Projects', 'project:read'),
    item('portfolio', 'Portfolio', 'portfolio:read'),
    item('planning', 'Planning', 'schedule:read'),
    item('tasks', 'Tasks', 'task:read'),
    item('meetings', 'Meetings', 'meeting:read'),
    item('handover', 'Handover', 'handover:read'),
  ] },
  { title: 'Site work', items: [
    item('reports', 'Daily reports', 'report:read'),
    item('attendance', 'Attendance', 'attendance:administer'),
    item('issues', 'Issues', 'issue:read'),
    item('inspections', 'Inspections', 'inspection:read'),
    item('safety', 'Safety', 'safety:read'),
    item('ncrs', 'Quality problems (NCR)', 'ncr:read'),
    item('equipment', 'Equipment', 'equipment:read'),
    item('assets', 'Assets', 'asset:read'),
    item('maintenance', 'Maintenance', 'maintenance:read'),
  ] },
  { title: 'Documents', items: [
    item('drawings', 'Drawings', 'drawing:read'),
    item('media', 'Media', 'media:read'),
    item('rfis', 'Questions (RFI)', 'rfi:read'),
    item('submittals', 'Submittals', 'submittal:read'),
    item('transmittals', 'Transmittals', 'transmittal:read'),
    item('forms', 'Custom forms', 'form:read'),
  ] },
  { title: 'Purchasing', items: [
    item('procurement', 'Procurement', 'mr:read'),
    item('rfqs', 'Quote requests (RFQ)', 'rfq:read'),
    item('quote-checks', 'Quotation check', 'rfq:read'),
    item('vendors', 'Vendor scores', 'po:read'),
    item('inventory', 'Inventory', 'inventory:read'),
  ] },
  { title: 'Money', items: [
    item('financials', 'Financials', 'finance:read'),
    item('finance', 'Finance', 'finance:read'),
    item('investors', 'Investors', 'investor:read'),
    item('estimates', 'Estimates', 'estimate:read'),
    item('contracts', 'Contracts', 'contract:read'),
    item('ra-bills', 'Running bills (RA)', 'rabill:read'),
    item('receipts', 'Receipts', 'receipt:read'),
    item('contractor-bills', 'Contractor bills', 'contractorbill:read'),
    item('billing', 'Vendor invoices', 'invoice:read'),
    item('reconciliation', 'Reconciliation', 'invoice:read'),
  ] },
  { title: 'Property, sales and support', items: [
    item('properties', 'Property radar', 'land:manage'),
    item('leads', 'Leads', 'lead:read'),
    item('proposals', 'Proposals', 'proposal:read'),
    item('support', 'Support', 'ticket:read'),
  ] },
  { title: 'People', items: [
    item('team', 'Team', 'membership:administer'),
    item('roles', 'Roles', 'membership:administer'),
    item('leave', 'Leave', 'leave:request', 'leave:read'),
    item('payroll', 'Payroll', 'payroll:read'),
  ] },
  { title: 'Settings', items: [
    item('branding', 'Branding', 'branding:read'),
    item('subscription', 'Subscription', 'subscription:read'),
    item('api-keys', 'API keys', 'apikey:read'),
    item('webhooks', 'Webhooks', 'webhook:manage'),
    item('jobs', 'Scheduled jobs', 'jobs:manage'),
    item('audit', 'Audit log', 'audit:read'),
  ] },
];

/** null permissions means they could not be loaded: show everything, the API still decides. */
export function visibleNav(permissions: string[] | null, search = ''): NavGroup[] {
  const q = search.trim().toLowerCase();
  return NAV.map((g) => ({
    title: g.title,
    items: g.items.filter((i) =>
      (!i.needs || !permissions || i.needs.some((n) => permissions.includes(n)))
      && (!q || i.label.toLowerCase().includes(q) || g.title.toLowerCase().includes(q))),
  })).filter((g) => g.items.length > 0);
}

export const isCurrent = (pathname: string, href: string) =>
  pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
