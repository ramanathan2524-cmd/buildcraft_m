'use client';

import { API_BASE_URL } from '@/lib/env';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export interface Org {
  id: string;
  name: string;
  slug: string;
  primary_role: string;
}
export interface Project {
  id: string;
  name: string;
  type: string;
  status: string;
  address: string | null;
  created_at: string;
}

/** Calls the BuildCraft API with the current access token and active org. */
async function apiFetch<T>(path: string, orgId?: string, init?: RequestInit): Promise<T> {
  const supabase = getSupabaseBrowserClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error('Not authenticated');

  const headers: Record<string, string> = {
    authorization: `Bearer ${session.access_token}`,
    ...(init?.headers as Record<string, string>),
  };
  if (orgId) headers['x-org-id'] = orgId;
  if (init?.body) headers['content-type'] = 'application/json';

  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, { ...init, headers });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new Error((problem as { detail?: string }).detail || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function listOrganizations(): Promise<Org[]> {
  return (await apiFetch<{ data: Org[] }>('/organizations')).data;
}

export async function listProjects(orgId: string): Promise<Project[]> {
  return (await apiFetch<{ data: Project[] }>('/projects', orgId)).data;
}

export async function createProject(
  orgId: string,
  input: { name: string; type?: string; address?: string },
): Promise<Project> {
  return (
    await apiFetch<{ data: Project }>('/projects', orgId, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).data;
}

export interface Invitation {
  id: string;
  email: string;
  role_key: string;
  project_id: string | null;
  status: string;
  created_at: string;
  expires_at: string;
  token?: string;
}

export async function listInvitations(orgId: string): Promise<Invitation[]> {
  return (await apiFetch<{ data: Invitation[] }>('/invitations', orgId)).data;
}

export async function createInvitation(
  orgId: string,
  input: { email: string; roleKey: string; projectId?: string },
): Promise<Invitation> {
  return (
    await apiFetch<{ data: Invitation }>('/invitations', orgId, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).data;
}

export async function revokeInvitation(orgId: string, id: string): Promise<void> {
  await apiFetch(`/invitations/${id}`, orgId, { method: 'DELETE' });
}

export interface OnboardingStatus {
  userId: string;
  email: string | null;
  needsOnboarding: boolean;
  memberships: { org_id: string; primary_role: string }[];
  invitations: { id: string; org_id: string; role_key: string; expires_at: string }[];
}

export async function getOnboarding(): Promise<OnboardingStatus> {
  return (await apiFetch<{ data: OnboardingStatus }>('/onboarding')).data;
}

export async function acceptInvitation(token: string): Promise<{ orgId: string }> {
  return (
    await apiFetch<{ data: { orgId: string } }>('/onboarding/accept', undefined, {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
  ).data;
}

export interface AttendanceRecord {
  id: string;
  project_id: string;
  site_id: string | null;
  user_id: string;
  status: string;
  check_in_at: string;
  check_out_at: string | null;
  within_geofence: boolean | null;
  gps_exception: boolean;
}

export async function listAttendance(orgId: string, projectId?: string): Promise<AttendanceRecord[]> {
  const q = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return (await apiFetch<{ data: AttendanceRecord[] }>(`/attendance${q}`, orgId)).data;
}

export interface Task {
  id: string;
  project_id: string;
  title: string;
  status: string;
  priority: string;
  assignee_id: string | null;
  version: number;
  due_at: string | null;
}

export async function listTasks(orgId: string, projectId: string): Promise<Task[]> {
  return (
    await apiFetch<{ data: Task[] }>(`/tasks?projectId=${encodeURIComponent(projectId)}`, orgId)
  ).data;
}

export async function createTask(
  orgId: string,
  input: { projectId: string; title: string; priority?: string },
): Promise<Task> {
  return (
    await apiFetch<{ data: Task }>('/tasks', orgId, { method: 'POST', body: JSON.stringify(input) })
  ).data;
}

export async function updateTaskStatus(
  orgId: string,
  id: string,
  status: string,
  version: number,
): Promise<Task> {
  return (
    await apiFetch<{ data: Task }>(`/tasks/${id}`, orgId, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
      headers: { 'if-match': String(version) },
    })
  ).data;
}

export interface MediaAsset {
  id: string;
  project_id: string;
  kind: string;
  content_type: string;
  filename: string | null;
  size_bytes: number | null;
  status: string;
  scan_status: string;
  created_at: string;
}

export async function listMedia(orgId: string, projectId: string): Promise<MediaAsset[]> {
  return (
    await apiFetch<{ data: MediaAsset[] }>(`/media?projectId=${encodeURIComponent(projectId)}`, orgId)
  ).data;
}

export async function getMediaDownloadUrl(orgId: string, id: string): Promise<string> {
  return (await apiFetch<{ data: { url: string } }>(`/media/${id}/download`, orgId)).data.url;
}

export interface Issue {
  id: string;
  project_id: string;
  title: string;
  severity: string;
  status: string;
  version: number;
  assignee_id: string | null;
  corrective_action: string | null;
}

export async function listIssues(orgId: string, projectId: string): Promise<Issue[]> {
  return (await apiFetch<{ data: Issue[] }>(`/issues?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}

export async function createIssue(
  orgId: string,
  input: { projectId: string; title: string; severity?: string },
): Promise<Issue> {
  return (await apiFetch<{ data: Issue }>('/issues', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function updateIssue(
  orgId: string,
  id: string,
  patch: { status?: string; correctiveAction?: string; severity?: string },
  version: number,
): Promise<Issue> {
  return (
    await apiFetch<{ data: Issue }>(`/issues/${id}`, orgId, {
      method: 'PATCH',
      body: JSON.stringify(patch),
      headers: { 'if-match': String(version) },
    })
  ).data;
}

export interface SafetyIncident {
  id: string;
  project_id: string;
  type: string;
  title: string;
  severity: string;
  status: string;
  version: number;
  closed_by: string | null;
}
export interface EmergencyContact {
  id: string;
  name: string;
  role: string | null;
  phone: string;
}

export async function listSafetyIncidents(orgId: string, projectId: string): Promise<SafetyIncident[]> {
  return (await apiFetch<{ data: SafetyIncident[] }>(`/safety/incidents?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function reportSafetyIncident(
  orgId: string,
  input: { projectId: string; title: string; type?: string; severity?: string },
): Promise<SafetyIncident> {
  return (await apiFetch<{ data: SafetyIncident }>('/safety/incidents', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function updateSafetyIncident(
  orgId: string,
  id: string,
  patch: { status?: string; correctiveAction?: string },
  version: number,
): Promise<SafetyIncident> {
  return (
    await apiFetch<{ data: SafetyIncident }>(`/safety/incidents/${id}`, orgId, {
      method: 'PATCH',
      body: JSON.stringify(patch),
      headers: { 'if-match': String(version) },
    })
  ).data;
}
export async function listEmergencyContacts(orgId: string, projectId: string): Promise<EmergencyContact[]> {
  return (await apiFetch<{ data: EmergencyContact[] }>(`/safety/emergency-contacts?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}

export interface InspectionTemplate {
  id: string;
  name: string;
  description: string | null;
  item_count: number;
}
export interface InspectionItem {
  id: string;
  text: string;
  response: string;
  comment: string | null;
}
export interface Inspection {
  id: string;
  title: string;
  status: string;
  version: number;
  signed_by: string | null;
  parent_inspection_id: string | null;
}
export interface InspectionDetail {
  inspection: Inspection;
  items: InspectionItem[];
}

export async function listInspectionTemplates(orgId: string): Promise<InspectionTemplate[]> {
  return (await apiFetch<{ data: InspectionTemplate[] }>('/inspections/templates', orgId)).data;
}
export async function createInspectionTemplate(
  orgId: string,
  input: { name: string; description?: string; items: string[] },
): Promise<{ id: string }> {
  return (await apiFetch<{ data: { id: string } }>('/inspections/templates', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function listInspections(orgId: string, projectId: string): Promise<Inspection[]> {
  return (await apiFetch<{ data: Inspection[] }>(`/inspections?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createInspection(
  orgId: string,
  input: { projectId: string; templateId: string; title?: string },
): Promise<InspectionDetail> {
  return (await apiFetch<{ data: InspectionDetail }>('/inspections', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getInspection(orgId: string, id: string): Promise<InspectionDetail> {
  return (await apiFetch<{ data: InspectionDetail }>(`/inspections/${id}`, orgId)).data;
}
export async function respondInspectionItem(
  orgId: string,
  inspectionId: string,
  itemId: string,
  input: { response: string; comment?: string },
): Promise<InspectionItem> {
  return (await apiFetch<{ data: InspectionItem }>(`/inspections/${inspectionId}/items/${itemId}`, orgId, { method: 'PATCH', body: JSON.stringify(input) })).data;
}
export async function submitInspection(orgId: string, id: string, version: number): Promise<Inspection> {
  return (await apiFetch<{ data: Inspection }>(`/inspections/${id}/submit`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}
export async function approveInspection(
  orgId: string,
  id: string,
  input: { result: 'passed' | 'failed'; signature: string },
  version: number,
): Promise<Inspection> {
  return (await apiFetch<{ data: Inspection }>(`/inspections/${id}/approve`, orgId, { method: 'POST', body: JSON.stringify(input), headers: { 'if-match': String(version) } })).data;
}

export interface DailyReport {
  id: string;
  project_id: string;
  report_date: string;
  status: string;
  summary: string | null;
  weather: string | null;
  metrics: Record<string, number>;
  submitted_by: string | null;
  version: number;
}

export async function listDailyReports(orgId: string, projectId: string): Promise<DailyReport[]> {
  return (await apiFetch<{ data: DailyReport[] }>(`/daily-reports?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function generateDailyReport(orgId: string, input: { projectId: string; reportDate: string }): Promise<DailyReport> {
  return (await apiFetch<{ data: DailyReport }>('/daily-reports/generate', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function updateDailyReport(orgId: string, id: string, patch: { summary?: string; weather?: string }, version: number): Promise<DailyReport> {
  return (await apiFetch<{ data: DailyReport }>(`/daily-reports/${id}`, orgId, { method: 'PATCH', body: JSON.stringify(patch), headers: { 'if-match': String(version) } })).data;
}
export async function submitDailyReport(orgId: string, id: string, version: number): Promise<DailyReport> {
  return (await apiFetch<{ data: DailyReport }>(`/daily-reports/${id}/submit`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export interface ApprovalInboxItem {
  request: {
    id: string;
    workflow_key: string;
    resource_type: string;
    resource_id: string;
    state: string;
    amount: string | null;
  };
  currentStep: { step_index: number; approver_ref: string };
}

export async function getApprovalInbox(orgId: string): Promise<ApprovalInboxItem[]> {
  return (await apiFetch<{ data: ApprovalInboxItem[] }>('/approvals/inbox', orgId)).data;
}
export async function actOnApproval(
  orgId: string,
  id: string,
  action: 'approve' | 'reject' | 'revise',
  comment?: string,
): Promise<void> {
  await apiFetch(`/approvals/requests/${id}/act`, orgId, { method: 'POST', body: JSON.stringify({ action, comment }) });
}

export interface Notification {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export async function listNotifications(orgId: string): Promise<Notification[]> {
  return (await apiFetch<{ data: Notification[] }>('/notifications', orgId)).data;
}
export async function getUnreadCount(orgId: string): Promise<number> {
  return (await apiFetch<{ data: { count: number } }>('/notifications/unread-count', orgId)).data.count;
}
export async function markNotificationRead(orgId: string, id: string): Promise<void> {
  await apiFetch(`/notifications/${id}/read`, orgId, { method: 'POST' });
}
export async function markAllNotificationsRead(orgId: string): Promise<void> {
  await apiFetch('/notifications/read-all', orgId, { method: 'POST' });
}

export interface ChatChannel { id: string; name: string | null; type: string; unread?: number }
export interface ChatMessage { id: string; body: string; sender_id: string | null; created_at: string }

export async function listChatChannels(orgId: string): Promise<ChatChannel[]> {
  return (await apiFetch<{ data: ChatChannel[] }>('/chat/channels', orgId)).data;
}
export async function createChatChannel(
  orgId: string,
  input: { name: string; type?: string; projectId?: string },
): Promise<ChatChannel> {
  return (await apiFetch<{ data: ChatChannel }>('/chat/channels', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function listChatMessages(orgId: string, channelId: string): Promise<ChatMessage[]> {
  return (await apiFetch<{ data: ChatMessage[] }>(`/chat/channels/${channelId}/messages`, orgId)).data;
}
export async function postChatMessage(orgId: string, channelId: string, body: string): Promise<ChatMessage> {
  return (await apiFetch<{ data: ChatMessage }>(`/chat/channels/${channelId}/messages`, orgId, { method: 'POST', body: JSON.stringify({ body }) })).data;
}
export async function markChatRead(orgId: string, channelId: string): Promise<void> {
  await apiFetch(`/chat/channels/${channelId}/read`, orgId, { method: 'POST' });
}

export interface Drawing {
  id: string;
  number: string;
  title: string;
  discipline: string;
  status: string;
  current_revision_id: string | null;
}
export interface DrawingRevision {
  id: string;
  revision: string;
  status: string;
  superseded?: boolean;
  notes: string | null;
}

export async function listDrawings(orgId: string, projectId: string): Promise<Drawing[]> {
  return (await apiFetch<{ data: Drawing[] }>(`/drawings?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createDrawing(
  orgId: string,
  input: { projectId: string; number: string; title: string; discipline?: string },
): Promise<Drawing> {
  return (await apiFetch<{ data: Drawing }>('/drawings', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getDrawing(orgId: string, id: string): Promise<{ drawing: Drawing; revisions: DrawingRevision[] }> {
  return (await apiFetch<{ data: { drawing: Drawing; revisions: DrawingRevision[] } }>(`/drawings/${id}`, orgId)).data;
}
export async function addDrawingRevision(orgId: string, drawingId: string, input: { revision: string; notes?: string }): Promise<DrawingRevision> {
  return (await apiFetch<{ data: DrawingRevision }>(`/drawings/${drawingId}/revisions`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function approveDrawingRevision(orgId: string, drawingId: string, revId: string): Promise<DrawingRevision> {
  return (await apiFetch<{ data: DrawingRevision }>(`/drawings/${drawingId}/revisions/${revId}/approve`, orgId, { method: 'POST' })).data;
}

export interface Rfi {
  id: string;
  number: string;
  subject: string;
  question: string;
  status: string;
  priority: string;
  answer: string | null;
  version: number;
}

export async function listRfis(orgId: string, projectId: string): Promise<Rfi[]> {
  return (await apiFetch<{ data: Rfi[] }>(`/rfis?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createRfi(
  orgId: string,
  input: { projectId: string; subject: string; question: string; priority?: string },
): Promise<Rfi> {
  return (await apiFetch<{ data: Rfi }>('/rfis', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function answerRfi(orgId: string, id: string, answer: string, version: number): Promise<Rfi> {
  return (await apiFetch<{ data: Rfi }>(`/rfis/${id}/answer`, orgId, { method: 'POST', body: JSON.stringify({ answer }), headers: { 'if-match': String(version) } })).data;
}
export async function updateRfi(orgId: string, id: string, patch: { status?: string }, version: number): Promise<Rfi> {
  return (await apiFetch<{ data: Rfi }>(`/rfis/${id}`, orgId, { method: 'PATCH', body: JSON.stringify(patch), headers: { 'if-match': String(version) } })).data;
}

export interface Vendor { id: string; name: string; contact_email: string | null; phone: string | null; status: string }
export interface MaterialRequest { id: string; number: string; title: string; status: string; version: number; reject_reason: string | null }

export async function listVendors(orgId: string): Promise<Vendor[]> {
  return (await apiFetch<{ data: Vendor[] }>('/vendors', orgId)).data;
}
export async function createVendor(orgId: string, input: { name: string; contactEmail?: string; phone?: string }): Promise<Vendor> {
  return (await apiFetch<{ data: Vendor }>('/vendors', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function listMaterialRequests(orgId: string, projectId: string): Promise<MaterialRequest[]> {
  return (await apiFetch<{ data: MaterialRequest[] }>(`/material-requests?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createMaterialRequest(
  orgId: string,
  input: { projectId: string; title: string; items: { description: string; quantity: number; unit?: string }[] },
): Promise<MaterialRequest> {
  return (await apiFetch<{ data: MaterialRequest }>('/material-requests', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function mrAction(
  orgId: string,
  id: string,
  action: 'submit' | 'approve' | 'reject',
  version: number,
  body?: object,
): Promise<MaterialRequest> {
  return (await apiFetch<{ data: MaterialRequest }>(`/material-requests/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

export interface PurchaseOrder { id: string; number: string; status: string; total: string; version: number }
export interface PoItem { id: string; description: string; quantity: string; unit: string; unit_price: string; received_qty: string }
export interface StockBalance { item_key: string; unit: string; balance: string }
export interface LedgerRow { item_key: string; direction: string; quantity: string; balance_after: string; ref_type: string | null; created_at: string }

export async function listPurchaseOrders(orgId: string, projectId: string): Promise<PurchaseOrder[]> {
  return (await apiFetch<{ data: PurchaseOrder[] }>(`/purchase-orders?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createPurchaseOrder(
  orgId: string,
  input: { projectId: string; vendorId: string; items: { description: string; quantity: number; unit?: string; unitPrice: number }[] },
): Promise<PurchaseOrder> {
  return (await apiFetch<{ data: PurchaseOrder }>('/purchase-orders', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getPurchaseOrder(orgId: string, id: string): Promise<{ po: PurchaseOrder; items: PoItem[] }> {
  return (await apiFetch<{ data: { po: PurchaseOrder; items: PoItem[] } }>(`/purchase-orders/${id}`, orgId)).data;
}
export async function issuePurchaseOrder(orgId: string, id: string, version: number): Promise<PurchaseOrder> {
  return (await apiFetch<{ data: PurchaseOrder }>(`/purchase-orders/${id}/issue`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}
export async function receivePurchaseOrder(orgId: string, id: string, lines: { poItemId: string; quantityReceived: number }[]): Promise<void> {
  await apiFetch(`/purchase-orders/${id}/receipts`, orgId, { method: 'POST', body: JSON.stringify({ lines }) });
}
export async function listInventory(orgId: string, projectId: string): Promise<StockBalance[]> {
  return (await apiFetch<{ data: StockBalance[] }>(`/inventory?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function consumeStock(orgId: string, input: { projectId: string; itemKey: string; quantity: number; unit?: string }): Promise<void> {
  await apiFetch('/inventory/consume', orgId, { method: 'POST', body: JSON.stringify(input) });
}
