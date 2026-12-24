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

export interface ProjectMember {
  user_id: string;
  display_name: string | null;
  email: string | null;
  project_role: string;
  status: string;
  created_at: string;
}

export async function listProjectMembers(orgId: string, projectId: string): Promise<ProjectMember[]> {
  return (await apiFetch<{ data: ProjectMember[] }>(`/projects/${projectId}/members`, orgId)).data;
}

export async function addProjectMember(
  orgId: string,
  projectId: string,
  input: { userId: string; projectRole?: string },
): Promise<ProjectMember> {
  return (await apiFetch<{ data: ProjectMember }>(`/projects/${projectId}/members`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function removeProjectMember(orgId: string, projectId: string, userId: string): Promise<void> {
  await apiFetch(`/projects/${projectId}/members/${userId}`, orgId, { method: 'DELETE' });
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

// --- Members & role administration (phase 1) -----------------------------
export interface Member {
  user_id: string; display_name: string | null; email: string | null;
  primary_role: string; status: string; roles: string[]; created_at: string;
}
export interface AssignableRole { id: string; key: string; name: string; is_system: boolean }

export async function listMembers(orgId: string): Promise<Member[]> {
  return (await apiFetch<{ data: Member[] }>('/memberships', orgId)).data;
}
export async function listAssignableRoles(orgId: string): Promise<AssignableRole[]> {
  return (await apiFetch<{ data: AssignableRole[] }>('/memberships/roles', orgId)).data;
}
export async function setMemberRole(orgId: string, userId: string, roleKey: string): Promise<Member> {
  return (await apiFetch<{ data: Member }>(`/memberships/${userId}/role`, orgId, {
    method: 'PATCH', body: JSON.stringify({ roleKey }),
  })).data;
}
export async function memberAction(
  orgId: string, userId: string, action: 'suspend' | 'reactivate' | 'revoke',
): Promise<Member> {
  return (await apiFetch<{ data: Member }>(`/memberships/${userId}/${action}`, orgId, { method: 'POST' })).data;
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

/** Self-service: create a new organization owned by the signed-in user. */
export async function createOrganization(input: {
  name: string;
  slug?: string;
  plan?: string;
}): Promise<{ orgId: string; slug: string; plan: string }> {
  return (
    await apiFetch<{ data: { orgId: string; slug: string; plan: string } }>('/onboarding/organizations', undefined, {
      method: 'POST',
      body: JSON.stringify(input),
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
export interface DayLabour { date: string; workers: number; shifts: number; hours: number }
export interface AttendanceAnalytics {
  windowStart: string;
  windowDays: number;
  totalShifts: number;
  uniqueWorkers: number;
  completedShifts: number;
  openShifts: number;
  totalHours: number;
  avgShiftHours: number | null;
  gpsExceptions: number;
  byDay: DayLabour[];
}
export async function getAttendanceAnalytics(orgId: string, days = 30): Promise<AttendanceAnalytics> {
  return (await apiFetch<{ data: AttendanceAnalytics }>(`/attendance/analytics?days=${days}`, orgId)).data;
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
export async function listMyTasks(orgId: string): Promise<Task[]> {
  return (await apiFetch<{ data: Task[] }>('/tasks/me', orgId)).data;
}
export interface TaskAnalytics {
  total: number;
  active: number;
  completed: number;
  blocked: number;
  overdue: number;
  dueSoon: number;
  highPriorityActive: number;
  byStatus: { open: number; in_progress: number; blocked: number; done: number; verified: number; cancelled: number };
  byPriority: { low: number; medium: number; high: number; urgent: number };
  completionRate: number | null;
}
export async function getTaskAnalytics(orgId: string, projectId: string): Promise<TaskAnalytics> {
  return (await apiFetch<{ data: TaskAnalytics }>(`/tasks/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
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

export interface IssueAnalytics {
  total: number;
  open: number;
  pendingClosure: number;
  closed: number;
  openSerious: number;
  byStatus: { open: number; in_progress: number; resolved: number; verified: number; closed: number };
  bySeverity: { low: number; medium: number; high: number; critical: number };
  aging: { within7: number; within30: number; over30: number; oldestDays: number | null; avgDays: number | null };
  closureRate: number | null;
}
export async function getIssueAnalytics(orgId: string, projectId: string): Promise<IssueAnalytics> {
  return (await apiFetch<{ data: IssueAnalytics }>(`/issues/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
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
export interface SafetyAnalytics {
  total: number;
  open: number;
  closed: number;
  openSerious: number;
  byType: { incident: number; near_miss: number; hazard: number };
  bySeverity: { low: number; medium: number; high: number; critical: number };
  byStatus: { reported: number; investigating: number; actioned: number; closed: number };
  closureRate: number | null;
  nearMissRatio: number | null;
}
export async function getSafetyAnalytics(orgId: string, projectId: string): Promise<SafetyAnalytics> {
  return (await apiFetch<{ data: SafetyAnalytics }>(`/safety/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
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
export interface InspectionStats {
  total: number;
  open: number;
  decided: number;
  byStatus: { draft: number; submitted: number; passed: number; failed: number; reinspect: number };
  passRate: number | null;
  firstPassRate: number | null;
  reinspectionRate: number | null;
}
export interface InspectionAnalytics {
  overall: InspectionStats;
  byTemplate: (InspectionStats & { templateId: string | null })[];
}

export async function listInspections(orgId: string, projectId: string): Promise<Inspection[]> {
  return (await apiFetch<{ data: Inspection[] }>(`/inspections?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getInspectionAnalytics(orgId: string, projectId: string): Promise<InspectionAnalytics> {
  return (await apiFetch<{ data: InspectionAnalytics }>(`/inspections/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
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
export interface ReportCoverage {
  windowStart: string;
  windowEnd: string;
  windowDays: number;
  submittedDays: number;
  draftDays: number;
  missingDays: number;
  missingDates: string[];
  coverageRate: number | null;
  currentStreak: number;
  lastSubmittedDate: string | null;
}
export async function getReportCoverage(orgId: string, projectId: string, days = 30): Promise<ReportCoverage> {
  return (await apiFetch<{ data: ReportCoverage }>(`/daily-reports/coverage?projectId=${encodeURIComponent(projectId)}&days=${days}`, orgId)).data;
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
export interface ApprovalAnalytics {
  total: number;
  byState: { pending: number; approved: number; rejected: number };
  pendingValue: number;
  byWorkflow: { workflow_key: string; pending: number; total: number }[];
}
export async function getApprovalAnalytics(orgId: string): Promise<ApprovalAnalytics> {
  return (await apiFetch<{ data: ApprovalAnalytics }>('/approvals/analytics', orgId)).data;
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
export interface ChatAttachment {
  id: string; kind: 'image' | 'video' | 'audio' | 'document'; filename: string;
  content_type: string; size_bytes: number; duration_ms: number | null;
}
export interface ChatMessage {
  id: string; body: string; sender_id: string | null; sender_name: string | null; created_at: string;
  mention_all: boolean; mentions: { id: string; name: string }[]; attachments: ChatAttachment[];
}
export interface ChatPerson { id: string; name: string; role: string | null }

export async function listChatChannels(orgId: string): Promise<ChatChannel[]> {
  return (await apiFetch<{ data: ChatChannel[] }>('/chat/channels', orgId)).data;
}
export async function createChatChannel(
  orgId: string,
  input: { name: string; type?: string; projectId?: string },
): Promise<ChatChannel> {
  return (await apiFetch<{ data: ChatChannel }>('/chat/channels', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function listChatMessages(orgId: string, channelId: string, before?: string): Promise<ChatMessage[]> {
  const q = before ? `?before=${encodeURIComponent(before)}` : '';
  return (await apiFetch<{ data: ChatMessage[] }>(`/chat/channels/${channelId}/messages${q}`, orgId)).data;
}
export async function postChatMessage(
  orgId: string,
  channelId: string,
  input: { body: string; mentions?: string[]; mentionAll?: boolean; addMentioned?: boolean; attachmentIds?: string[] },
): Promise<ChatMessage & { notTagged: string[] }> {
  return (await apiFetch<{ data: ChatMessage & { notTagged: string[] } }>(`/chat/channels/${channelId}/messages`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function markChatRead(orgId: string, channelId: string): Promise<void> {
  await apiFetch(`/chat/channels/${channelId}/read`, orgId, { method: 'POST' });
}

export async function listChatPeople(orgId: string): Promise<ChatPerson[]> {
  return (await apiFetch<{ data: ChatPerson[] }>('/chat/people', orgId)).data;
}
export async function getChatMembers(orgId: string, channelId: string): Promise<{ user_id: string; name: string }[]> {
  return (await apiFetch<{ data: { members: { user_id: string; name: string }[] } }>(`/chat/channels/${channelId}`, orgId)).data.members;
}
/** Upload one file straight to private storage; returns the id to send with a message. */
export async function uploadChatFile(
  orgId: string, channelId: string, file: Blob, filename: string, contentType: string, durationMs?: number,
): Promise<{ id: string; kind: ChatAttachment['kind'] }> {
  const { data: r } = await apiFetch<{
    data: { id: string; kind: ChatAttachment['kind']; contentType: string; upload: { url: string; bucket: string; path: string } };
  }>(`/chat/channels/${channelId}/attachments`, orgId, {
    method: 'POST', body: JSON.stringify({ filename: filename.slice(-255), contentType, byteSize: file.size, durationMs }),
  });
  try {
    const token = new URL(r.upload.url).searchParams.get('token');
    if (!token) throw new Error('Upload was not authorized');
    // Storage records the Blob's own type, so give it exactly the approved one.
    const { error } = await getSupabaseBrowserClient().storage.from(r.upload.bucket)
      .uploadToSignedUrl(r.upload.path, token, new Blob([file], { type: r.contentType }), { contentType: r.contentType });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    await apiFetch(`/chat/attachments/${r.id}/finalize`, orgId, { method: 'POST' });
  } catch (err) {
    await discardChatFile(orgId, r.id).catch(() => undefined);
    throw err;
  }
  return { id: r.id, kind: r.kind };
}
export async function discardChatFile(orgId: string, id: string): Promise<void> {
  await apiFetch(`/chat/attachments/${id}`, orgId, { method: 'DELETE' });
}
export async function getChatFileUrl(orgId: string, id: string): Promise<string> {
  return (await apiFetch<{ data: { url: string } }>(`/chat/attachments/${id}/url`, orgId)).data.url;
}

/** What the signed-in user may do in this org. For hiding buttons; the API enforces it. */
export async function getMyPermissions(orgId: string): Promise<string[]> {
  return (await apiFetch<{ data: string[] }>('/organizations/active/permissions', orgId)).data;
}

// --- Land register -------------------------------------------------------
export type AreaUnit = 'sqft' | 'sqm' | 'cent' | 'ground' | 'acre' | 'hectare';
export interface Plot {
  id: string; project_id: string | null; project_name: string | null; label: string | null;
  district: string; taluk: string; village: string; street: string | null; survey_no: string; subdivision_no: string;
  patta_no: string | null; owner_name: string | null; owner_hidden: boolean; owner_type: string; land_use: string;
  extent_sqm: number; drawn_area_sqm: number | null;
  geometry: { type: 'MultiPolygon'; coordinates: number[][][][] } | null; lat: number | null; lng: number | null;
  record_status: 'unverified' | 'verified' | 'disputed'; verified_at: string | null; verified_by_name: string | null;
  verification_ref: string | null; notes: string | null; version: number;
  guideline_rate: string | null; guideline_unit: AreaUnit | null; guideline_from: string | null;
  guideline_source: string | null; guideline_match: 'survey' | 'street' | 'village' | null; guideline_value: string | null;
}
export interface PlotInput {
  projectId?: string | null; label?: string; district?: string; taluk?: string; village?: string; street?: string;
  surveyNo?: string; subdivisionNo?: string; pattaNo?: string; ownerName?: string; ownerType?: string; landUse?: string;
  extent?: number; extentUnit?: string; geometry?: unknown; lat?: number; lng?: number; notes?: string; version?: number;
}
export interface GuidelineRate {
  id: string; district: string; village: string; street: string | null; survey_no: string | null;
  subdivision_no: string | null; land_use: string | null; rate: string; unit: AreaUnit; effective_from: string; source_ref: string;
}
export interface GuidelineRateInput {
  district: string; village: string; street?: string; surveyNo?: string; subdivisionNo?: string; landUse?: string;
  rate: number; unit: string; effectiveFrom: string; sourceRef: string;
}
export interface Feasibility {
  plotAreaSqm: number; allowed: boolean; issues: string[]; rule: string; maxHeightM: number; maxFloors: string | null;
  maxDwellings: number | null; maxCommercialSqm: number | null; fsi: number; maxFloorAreaSqm: number;
  premium: { percent: number; extraFloorAreaSqm: number; charge: number | null } | null;
  setbacks: { frontM: number; rearM: number; sideM: number; sides: 0 | 1 | 2; note: string | null };
  footprintSqm: number | null; floorsToUseFsi: number | null; notice: string;
}
export interface ProjectSite { id: string; project_id: string; project_name: string; status: string; name: string; lat: number; lng: number }

const post = (body?: unknown): RequestInit => ({ method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export async function listPlots(orgId: string, q?: string): Promise<{ parcels: Plot[]; truncated: boolean }> {
  return (await apiFetch<{ data: { parcels: Plot[]; truncated: boolean } }>(`/land/parcels${q ? `?q=${encodeURIComponent(q)}` : ''}`, orgId)).data;
}
export async function savePlot(orgId: string, input: PlotInput, id?: string): Promise<Plot> {
  const path = id ? `/land/parcels/${id}` : '/land/parcels';
  return (await apiFetch<{ data: Plot }>(path, orgId, { method: id ? 'PATCH' : 'POST', body: JSON.stringify(input) })).data;
}
export async function deletePlot(orgId: string, id: string): Promise<void> {
  await apiFetch(`/land/parcels/${id}`, orgId, { method: 'DELETE' });
}
export async function verifyPlot(orgId: string, id: string, status: string, reference?: string): Promise<Plot> {
  return (await apiFetch<{ data: Plot }>(`/land/parcels/${id}/verify`, orgId, post({ status, reference }))).data;
}
export async function importPlots(orgId: string, parcels: unknown[]): Promise<{ created: number; errors: { row: number; message: string }[] }> {
  return (await apiFetch<{ data: { created: number; errors: { row: number; message: string }[] } }>('/land/parcels/import', orgId, post({ parcels }))).data;
}
export async function getFeasibility(orgId: string, id: string, params: Record<string, string>): Promise<Feasibility> {
  return (await apiFetch<{ data: Feasibility }>(`/land/parcels/${id}/feasibility?${new URLSearchParams(params)}`, orgId)).data;
}
export async function listGuidelineRates(orgId: string): Promise<GuidelineRate[]> {
  return (await apiFetch<{ data: GuidelineRate[] }>('/land/rates', orgId)).data;
}
export async function addGuidelineRates(orgId: string, rates: GuidelineRateInput[]): Promise<void> {
  await apiFetch('/land/rates', orgId, post({ rates }));
}
export async function deleteGuidelineRate(orgId: string, id: string): Promise<void> {
  await apiFetch(`/land/rates/${id}`, orgId, { method: 'DELETE' });
}
export async function listProjectSites(orgId: string): Promise<ProjectSite[]> {
  return (await apiFetch<{ data: ProjectSite[] }>('/land/sites', orgId)).data;
}
export async function setProjectSite(orgId: string, projectId: string, lat: number, lng: number): Promise<void> {
  await apiFetch('/land/sites', orgId, post({ projectId, lat, lng }));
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

export interface DrawingRegisterItem {
  drawingId: string;
  number: string;
  title: string;
  discipline: string;
  status: string;
  currentRevision: string | null;
  currentRevisionId: string | null;
  latestRevision: string | null;
  revisionCount: number;
  supersededCount: number;
  pending: boolean;
}
export interface DrawingRegister {
  totals: {
    drawings: number;
    approved: number;
    draft: number;
    withPending: number;
    totalRevisions: number;
    superseded: number;
    byDiscipline: { architectural: number; structural: number; mep: number; civil: number; other: number };
  };
  drawings: DrawingRegisterItem[];
}

export async function listDrawings(orgId: string, projectId: string): Promise<Drawing[]> {
  return (await apiFetch<{ data: Drawing[] }>(`/drawings?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getDrawingRegister(orgId: string, projectId: string): Promise<DrawingRegister> {
  return (await apiFetch<{ data: DrawingRegister }>(`/drawings/register?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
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

// --- RFQs / vendor comparison (phase 4) ----------------------------------
export interface Rfq {
  id: string; project_id: string; number: string; title: string; mr_id: string | null;
  status: string; due_date: string | null; notes: string | null; awarded_quote_id: string | null;
  version: number; created_at: string;
}
export interface RfqItem { id: string; description: string; quantity: string; unit: string }
export interface RfqVendor { id: string; vendor_id: string; vendor_name: string; status: string }
export interface Quotation {
  id: string; vendor_id: string; vendor_name: string; status: string; total: string;
  lead_time_days: number | null; notes: string | null; submitted_at: string; version: number;
}
export interface QuotationLine { quotation_id: string; rfq_item_id: string; unit_price: string; amount: string; note: string | null }
export interface RfqDetail { rfq: Rfq; items: RfqItem[]; vendors: RfqVendor[]; quotations: Quotation[]; lines: QuotationLine[] }
export interface RfqAnalytics {
  total: number;
  byStatus: { draft: number; sent: number; awarded: number; cancelled: number };
  open: number;
  overdue: number;
  awardedValue: number;
  invitedTotal: number;
  quotedTotal: number;
  responseRate: number | null;
}

export async function listRfqs(orgId: string, projectId: string): Promise<Rfq[]> {
  return (await apiFetch<{ data: Rfq[] }>(`/rfqs?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getRfqAnalytics(orgId: string, projectId: string): Promise<RfqAnalytics> {
  return (await apiFetch<{ data: RfqAnalytics }>(`/rfqs/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getRfq(orgId: string, id: string): Promise<RfqDetail> {
  return (await apiFetch<{ data: RfqDetail }>(`/rfqs/${id}`, orgId)).data;
}
export async function createRfq(
  orgId: string,
  input: { projectId: string; title: string; dueDate?: string; items?: { description: string; quantity: number; unit?: string }[]; vendorIds?: string[] },
): Promise<Rfq> {
  return (await apiFetch<{ data: Rfq }>('/rfqs', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function addRfqItem(orgId: string, id: string, input: { description: string; quantity: number; unit?: string }): Promise<RfqItem> {
  return (await apiFetch<{ data: RfqItem }>(`/rfqs/${id}/items`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function addRfqVendor(orgId: string, id: string, input: { vendorId: string }): Promise<RfqVendor> {
  return (await apiFetch<{ data: RfqVendor }>(`/rfqs/${id}/vendors`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function recordQuotation(
  orgId: string, id: string, input: { vendorId: string; leadTimeDays?: number; notes?: string; lines: { rfqItemId: string; unitPrice: number; note?: string }[] },
): Promise<Quotation> {
  return (await apiFetch<{ data: Quotation }>(`/rfqs/${id}/quotations`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function sendRfq(orgId: string, id: string, version: number): Promise<Rfq> {
  return (await apiFetch<{ data: Rfq }>(`/rfqs/${id}/send`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}
export async function awardRfq(orgId: string, id: string, quotationId: string, version: number): Promise<Rfq> {
  return (await apiFetch<{ data: Rfq }>(`/rfqs/${id}/award`, orgId, { method: 'POST', body: JSON.stringify({ quotationId }), headers: { 'if-match': String(version) } })).data;
}

// --- Transmittals (document control, phase 3) ----------------------------
export interface Transmittal {
  id: string; number: string; subject: string; to_party: string; attention: string | null;
  purpose: string; method: string; notes: string | null; status: string;
  issued_by: string | null; issued_at: string | null; acknowledged_by: string | null;
  created_by: string | null; version: number; created_at: string;
}
export interface TransmittalItem {
  id: string; transmittal_id: string; item_type: string; item_id: string | null;
  description: string | null; copies: number; media_asset_id: string | null; created_at: string;
}
export interface TransmittalDetail { transmittal: Transmittal; items: TransmittalItem[] }
export interface TransmittalAnalytics {
  total: number;
  byStatus: { draft: number; issued: number; acknowledged: number };
  byPurpose: { purpose: string; count: number }[];
  awaitingAck: number;
  acknowledged: number;
  staleAwaitingAck: number;
  oldestAwaitingAckDays: number;
  ackRate: number | null;
}

export async function listTransmittals(orgId: string, projectId: string): Promise<Transmittal[]> {
  return (await apiFetch<{ data: Transmittal[] }>(`/transmittals?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getTransmittalAnalytics(orgId: string, projectId: string): Promise<TransmittalAnalytics> {
  return (await apiFetch<{ data: TransmittalAnalytics }>(`/transmittals/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getTransmittal(orgId: string, id: string): Promise<TransmittalDetail> {
  return (await apiFetch<{ data: TransmittalDetail }>(`/transmittals/${id}`, orgId)).data;
}
export async function createTransmittal(
  orgId: string,
  input: { projectId: string; subject: string; toParty: string; attention?: string; purpose?: string; method?: string; notes?: string },
): Promise<Transmittal> {
  return (await apiFetch<{ data: Transmittal }>('/transmittals', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function addTransmittalItem(
  orgId: string, id: string, input: { itemType: string; itemId?: string; description?: string; copies?: number },
): Promise<TransmittalItem> {
  return (await apiFetch<{ data: TransmittalItem }>(`/transmittals/${id}/items`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function transmittalAction(
  orgId: string, id: string, action: 'issue' | 'acknowledge', version: number,
): Promise<Transmittal> {
  return (await apiFetch<{ data: Transmittal }>(`/transmittals/${id}/${action}`, orgId, {
    method: 'POST', headers: { 'if-match': String(version) },
  })).data;
}

// --- Equipment / plant (phase 3) -----------------------------------------
export interface Equipment {
  id: string; code: string; name: string; category: string; ownership: string;
  hire_vendor_id: string | null; daily_rate: string; status: string;
  current_project_id: string | null; notes: string | null; version: number; created_at: string;
}
export interface EquipmentLog {
  id: string; equipment_id: string; project_id: string | null; log_type: string;
  log_date: string; hours: string; cost: string; note: string | null; logged_by: string | null; created_at: string;
}
export interface EquipmentDetail { equipment: Equipment; logs: EquipmentLog[] }
export interface EquipmentLogTypeStat { count: number; hours: number; cost: number }
export interface EquipmentAnalytics {
  fleet: {
    total: number; operational: number;
    byStatus: { available: number; assigned: number; maintenance: number; retired: number };
    utilizationRate: number | null; maintenanceRate: number | null; assignedDailyRate: number;
  };
  logs: {
    byType: { usage: EquipmentLogTypeStat; maintenance: EquipmentLogTypeStat; breakdown: EquipmentLogTypeStat; transfer: EquipmentLogTypeStat };
    totalHours: number; totalCost: number;
  };
}
export const EQUIPMENT_CATEGORIES = ['excavator', 'crane', 'loader', 'vehicle', 'generator', 'pump', 'power_tool', 'other'] as const;
export const EQUIPMENT_LOG_TYPES = ['usage', 'maintenance', 'breakdown', 'transfer'] as const;

export async function listEquipment(orgId: string, filter: { status?: string; projectId?: string } = {}): Promise<Equipment[]> {
  const qs = new URLSearchParams();
  if (filter.status) qs.set('status', filter.status);
  if (filter.projectId) qs.set('projectId', filter.projectId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return (await apiFetch<{ data: Equipment[] }>(`/equipment${suffix}`, orgId)).data;
}
export async function getEquipmentAnalytics(orgId: string): Promise<EquipmentAnalytics> {
  return (await apiFetch<{ data: EquipmentAnalytics }>('/equipment/analytics', orgId)).data;
}
export async function getEquipment(orgId: string, id: string): Promise<EquipmentDetail> {
  return (await apiFetch<{ data: EquipmentDetail }>(`/equipment/${id}`, orgId)).data;
}
export async function createEquipment(
  orgId: string,
  input: { name: string; category?: string; ownership?: 'owned' | 'hired'; dailyRate?: number; notes?: string },
): Promise<Equipment> {
  return (await apiFetch<{ data: Equipment }>('/equipment', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function assignEquipment(orgId: string, id: string, projectId: string, version: number): Promise<Equipment> {
  return (await apiFetch<{ data: Equipment }>(`/equipment/${id}/assign`, orgId, { method: 'POST', body: JSON.stringify({ projectId }), headers: { 'if-match': String(version) } })).data;
}
export async function equipmentAction(
  orgId: string, id: string, action: 'release' | 'maintenance' | 'return' | 'retire', version: number,
): Promise<Equipment> {
  return (await apiFetch<{ data: Equipment }>(`/equipment/${id}/${action}`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}
export async function addEquipmentLog(
  orgId: string, id: string,
  input: { logType: string; projectId?: string; logDate?: string; hours?: number; cost?: number; note?: string },
): Promise<EquipmentLog> {
  return (await apiFetch<{ data: EquipmentLog }>(`/equipment/${id}/logs`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export type RfiResponseState = 'no_due_date' | 'on_track' | 'due_soon' | 'overdue' | 'answered' | 'closed';
export interface RfiResponse {
  state: RfiResponseState;
  dueDate: string | null;
  daysRemaining: number | null;
  overdue: boolean;
  answeredLate: boolean | null;
}
export interface Rfi {
  id: string;
  number: string;
  subject: string;
  question: string;
  status: string;
  priority: string;
  answer: string | null;
  response?: RfiResponse;
  version: number;
}
export interface RfiWorklistItem {
  id: string;
  number: string;
  subject: string;
  projectId: string;
  priority: string;
  assigneeId: string | null;
  state: 'overdue' | 'due_soon';
  dueDate: string;
  daysRemaining: number;
}

export async function listRfis(orgId: string, projectId: string): Promise<Rfi[]> {
  return (await apiFetch<{ data: Rfi[] }>(`/rfis?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function listRfiResponseDue(
  orgId: string,
  opts: { projectId?: string; scope?: string } = {},
): Promise<RfiWorklistItem[]> {
  const qs = new URLSearchParams();
  if (opts.projectId) qs.set('projectId', opts.projectId);
  if (opts.scope) qs.set('scope', opts.scope);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return (await apiFetch<{ data: RfiWorklistItem[] }>(`/rfis/response-due${suffix}`, orgId)).data;
}
export async function createRfi(
  orgId: string,
  input: { projectId: string; subject: string; question: string; priority?: string; dueDate?: string },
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
export async function shareVendorPortal(orgId: string, id: string): Promise<{ token: string; expiresAt: string }> {
  return (await apiFetch<{ data: { token: string; expiresAt: string } }>(`/vendors/${id}/share`, orgId, { method: 'POST' })).data;
}
export async function revokeVendorPortal(orgId: string, id: string): Promise<void> {
  await apiFetch(`/vendors/${id}/share`, orgId, { method: 'DELETE' });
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
export interface VendorSpend { vendorId: string | null; vendorName: string | null; committed: number; poCount: number }
export interface ProcurementAnalytics {
  totalPos: number;
  byStatus: { draft: number; issued: number; received: number; cancelled: number };
  committedSpend: number;
  receivedValue: number;
  outstandingValue: number;
  draftValue: number;
  byVendor: VendorSpend[];
}
export async function getProcurementAnalytics(orgId: string, projectId: string): Promise<ProcurementAnalytics> {
  return (await apiFetch<{ data: ProcurementAnalytics }>(`/purchase-orders/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function listInventory(orgId: string, projectId: string): Promise<StockBalance[]> {
  return (await apiFetch<{ data: StockBalance[] }>(`/inventory?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export interface InventoryAnalytics {
  totalItems: number;
  inStock: number;
  depleted: number;
  negative: number;
  negativeItems: { item_key: string; unit: string; balance: number }[];
}
export async function getInventoryAnalytics(orgId: string, projectId: string): Promise<InventoryAnalytics> {
  return (await apiFetch<{ data: InventoryAnalytics }>(`/inventory/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function consumeStock(orgId: string, input: { projectId: string; itemKey: string; quantity: number; unit?: string }): Promise<void> {
  await apiFetch('/inventory/consume', orgId, { method: 'POST', body: JSON.stringify(input) });
}
export async function sharePurchaseOrder(orgId: string, id: string): Promise<{ token: string; expiresAt: string }> {
  return (await apiFetch<{ data: { token: string; expiresAt: string } }>(`/purchase-orders/${id}/share`, orgId, { method: 'POST' })).data;
}
export async function revokePurchaseOrderShare(orgId: string, id: string): Promise<void> {
  await apiFetch(`/purchase-orders/${id}/share`, orgId, { method: 'DELETE' });
}

// --- Finance (phase 5): cost codes, budgets, expenses --------------------
export interface CostCode { id: string; code: string; name: string }
export interface BudgetVsActual { cost_code_id: string; code: string; name: string; budget: string; actual: string }
export interface Expense {
  id: string; number: string; description: string; amount: string; status: string;
  cost_code_id: string | null; reverses_id: string | null; created_by: string | null;
  approved_by: string | null; version: number;
}

export async function listCostCodes(orgId: string): Promise<CostCode[]> {
  return (await apiFetch<{ data: CostCode[] }>('/finance/cost-codes', orgId)).data;
}
export async function createCostCode(orgId: string, input: { code: string; name: string }): Promise<CostCode> {
  return (await apiFetch<{ data: CostCode }>('/finance/cost-codes', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function setBudgetLine(orgId: string, input: { projectId: string; costCodeId: string; amount: number }): Promise<void> {
  await apiFetch('/finance/budget', orgId, { method: 'PUT', body: JSON.stringify(input) });
}
export async function getBudgetVsActual(orgId: string, projectId: string): Promise<BudgetVsActual[]> {
  return (await apiFetch<{ data: BudgetVsActual[] }>(`/finance/budget-vs-actual?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}

export type BudgetStatus = 'no_budget' | 'under' | 'near' | 'over';
export interface BudgetHealthLine {
  costCodeId: string; code: string; name: string;
  budget: number; actual: number; remaining: number;
  utilizationPct: number | null; status: BudgetStatus;
}
export interface BudgetHealth {
  nearThresholdPct: number;
  lines: BudgetHealthLine[];
  summary: { budget: number; actual: number; remaining: number; utilizationPct: number | null; status: BudgetStatus; overCount: number; nearCount: number; noBudgetCount: number };
}
export async function getBudgetHealth(orgId: string, projectId: string, near?: number): Promise<BudgetHealth> {
  const q = near != null ? `&near=${near}` : '';
  return (await apiFetch<{ data: BudgetHealth }>(`/finance/budget-health?projectId=${encodeURIComponent(projectId)}${q}`, orgId)).data;
}

export interface FinanceSummary {
  budget: { budgeted: string; actualCost: string; variance: string };
  commitments: { issuedPoTotal: string };
  payable: { invoicedApproved: string; paid: string; outstanding: string };
  contracts: { originalValue: string; approvedChangeOrders: string; revisedValue: string };
  receivable: { certifiedGross: string; certifiedNet: string; received: string; outstanding: string };
  profitability: { revenueCertified: string; costToDate: string; grossProfit: string; marginPct: string };
  cash: { cashIn: string; cashOut: string; net: string };
}
export async function getFinanceSummary(orgId: string, projectId: string): Promise<FinanceSummary> {
  return (await apiFetch<{ data: FinanceSummary }>(`/finance/summary?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export interface GstPosition {
  outputGst: { cgst: string; sgst: string; igst: string; total: string };
  inputGst: { cgst: string; sgst: string; igst: string; total: string };
  netGstPayable: string;
  tds: { payableToGovt: string; creditReceivable: string };
}
export async function getGstPosition(orgId: string, projectId: string): Promise<GstPosition> {
  return (await apiFetch<{ data: GstPosition }>(`/finance/gst-position?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function listExpenses(orgId: string, projectId: string): Promise<Expense[]> {
  return (await apiFetch<{ data: Expense[] }>(`/finance/expenses?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createExpense(
  orgId: string,
  input: { projectId: string; costCodeId: string; description: string; amount: number; incurredOn?: string },
): Promise<Expense> {
  return (await apiFetch<{ data: Expense }>('/finance/expenses', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function expenseAction(
  orgId: string,
  id: string,
  action: 'submit' | 'approve' | 'reject',
  version: number,
  body?: { rejectReason?: string },
): Promise<Expense> {
  return (await apiFetch<{ data: Expense }>(`/finance/expenses/${id}/${action}`, orgId, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
    headers: { 'if-match': String(version) },
  })).data;
}
export async function reverseExpense(orgId: string, id: string): Promise<Expense> {
  return (await apiFetch<{ data: Expense }>(`/finance/expenses/${id}/reverse`, orgId, { method: 'POST' })).data;
}

// --- Billing / accounts-payable (phase 5): vendor invoices + payments ----
export interface Invoice {
  id: string; number: string; vendor_id: string; po_id: string | null; vendor_ref: string | null;
  description: string; amount: string; tax_amount: string; status: string;
  gst_rate: string; gst_treatment: string; cgst: string; sgst: string; igst: string;
  tds_section: string | null; tds_rate: string; tds_amount: string;
  created_by: string | null; approved_by: string | null; version: number;
}
export interface Payment {
  id: string; number: string; invoice_id: string; amount: string; method: string;
  reference: string | null; status: string; created_by: string | null; approved_by: string | null; version: number;
}
export interface InvoiceDetail {
  invoice: Invoice; payments: Payment[];
  gross: string; tds: string; netPayable: string; paid: string; outstanding: string;
}
export interface TaxSummary {
  taxable: string;
  gstInput: { cgst: string; sgst: string; igst: string; total: string };
  tdsBySection: Array<{ section: string; base: string; amount: string }>;
  tdsTotal: string; gross: string; netPayable: string;
}

export async function listInvoices(orgId: string, projectId: string): Promise<Invoice[]> {
  return (await apiFetch<{ data: Invoice[] }>(`/billing/invoices?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export interface AgingBucket { amount: number; count: number }
export interface InvoiceAging {
  approvedCount: number;
  totalPayable: number;
  totalPaid: number;
  outstanding: number;
  overdueOutstanding: number;
  fullyPaid: number;
  partiallyPaid: number;
  unpaid: number;
  aging: { current: AgingBucket; d1_30: AgingBucket; d31_60: AgingBucket; d60plus: AgingBucket };
}
export async function getInvoiceAging(orgId: string, projectId: string): Promise<InvoiceAging> {
  return (await apiFetch<{ data: InvoiceAging }>(`/billing/aging?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createInvoice(
  orgId: string,
  input: {
    projectId: string; vendorId: string; poId?: string; description: string; amount: number;
    taxAmount?: number; gstRate?: number; gstTreatment?: 'none' | 'intra' | 'inter';
    tdsSection?: string; tdsRate?: number; vendorRef?: string; invoiceDate?: string; dueDate?: string;
  },
): Promise<Invoice> {
  return (await apiFetch<{ data: Invoice }>('/billing/invoices', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getTaxSummary(orgId: string, projectId: string): Promise<TaxSummary> {
  return (await apiFetch<{ data: TaxSummary }>(`/billing/tax-summary?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getInvoice(orgId: string, id: string): Promise<InvoiceDetail> {
  return (await apiFetch<{ data: InvoiceDetail }>(`/billing/invoices/${id}`, orgId)).data;
}
export async function invoiceAction(
  orgId: string, id: string, action: 'submit' | 'approve' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<Invoice> {
  return (await apiFetch<{ data: Invoice }>(`/billing/invoices/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}
export async function listPayments(orgId: string, projectId: string): Promise<Payment[]> {
  return (await apiFetch<{ data: Payment[] }>(`/billing/payments?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createPayment(
  orgId: string, input: { invoiceId: string; amount: number; method?: string; reference?: string; paidOn?: string },
): Promise<Payment> {
  return (await apiFetch<{ data: Payment }>('/billing/payments', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function paymentAction(
  orgId: string, id: string, action: 'submit' | 'approve' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<Payment> {
  return (await apiFetch<{ data: Payment }>(`/billing/payments/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

// --- Audit log (phase 1) -------------------------------------------------
export interface AuditEntry {
  id: string; action: string; resource_type: string; resource_id: string | null;
  actor_id: string | null; actor_name: string | null; actor_email: string | null;
  before: unknown; after: unknown; created_at: string;
}
export interface AuditPage { items: AuditEntry[]; limit: number; offset: number; hasMore: boolean }
export interface AuditFacets { resourceTypes: string[]; actions: string[] }

export async function listAudit(
  orgId: string,
  filter: { resourceType?: string; action?: string; actorId?: string; since?: string; until?: string; limit?: number; offset?: number } = {},
): Promise<AuditPage> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v !== undefined && v !== '') q.set(k, String(v));
  const qs = q.toString();
  return (await apiFetch<{ data: AuditPage }>(`/audit${qs ? `?${qs}` : ''}`, orgId)).data;
}
export async function getAuditFacets(orgId: string): Promise<AuditFacets> {
  return (await apiFetch<{ data: AuditFacets }>('/audit/facets', orgId)).data;
}

// --- Invoice reconciliation (three-way match, phase 4) -------------------
export interface ReconciliationComputed {
  po_id: string; po_number: string;
  ordered_amount: string; received_amount: string; invoiced_amount: string;
  this_invoice_amount: string; other_invoiced_amount: string;
  ordered_variance: string; received_variance: string;
  vendor_matches: boolean;
  result: 'matched' | 'over_ordered' | 'over_received' | 'under_billed';
}
export interface Reconciliation {
  id: string; invoice_id: string; po_id: string;
  ordered_amount: string; received_amount: string; invoiced_amount: string;
  this_invoice_amount: string; ordered_variance: string; received_variance: string;
  tolerance: string; result: string; decision: string; note: string | null;
  version: number; created_at: string;
}
export interface ReconciliationView {
  invoice: { id: string; number: string };
  computed: ReconciliationComputed;
  reconciliation: Reconciliation | null;
}
export async function getReconciliation(orgId: string, invoiceId: string): Promise<ReconciliationView> {
  return (await apiFetch<{ data: ReconciliationView }>(`/reconciliation/invoices/${invoiceId}`, orgId)).data;
}
export async function reconcileInvoice(
  orgId: string, invoiceId: string, input: { decision: 'accepted' | 'disputed'; tolerance?: number; note?: string },
): Promise<Reconciliation> {
  return (await apiFetch<{ data: Reconciliation }>(`/reconciliation/invoices/${invoiceId}`, orgId, {
    method: 'POST', body: JSON.stringify(input),
  })).data;
}
export interface ReconciliationAnalytics {
  total: number;
  byResult: { matched: number; over_ordered: number; over_received: number; under_billed: number };
  byDecision: { pending: number; accepted: number; disputed: number };
  exceptions: number;
  disputed: number;
  overBilledExposure: number;
}
export async function listReconciliations(orgId: string, projectId: string): Promise<Reconciliation[]> {
  return (await apiFetch<{ data: Reconciliation[] }>(`/reconciliation?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getReconciliationAnalytics(orgId: string, projectId: string): Promise<ReconciliationAnalytics> {
  return (await apiFetch<{ data: ReconciliationAnalytics }>(`/reconciliation/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}

// --- Contracts & change orders (phase 5) ---------------------------------
export interface Contract {
  id: string; number: string; title: string; counterparty: string; kind: string;
  original_value: string; status: string; created_by: string | null; activated_by: string | null; version: number;
}
export interface ChangeOrder {
  id: string; number: string; description: string; amount: string; status: string;
  created_by: string | null; approved_by: string | null; version: number;
}
export interface ContractDetail {
  contract: Contract; changeOrders: ChangeOrder[]; originalValue: string; approvedAdjustments: string; revisedValue: string;
}

export async function listContracts(orgId: string, projectId: string): Promise<Contract[]> {
  return (await apiFetch<{ data: Contract[] }>(`/contracts?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export interface ContractKindRollup { count: number; original: number; changeOrders: number; revised: number }
export interface ContractAnalytics {
  total: number;
  byStatus: { draft: number; active: number; closed: number; cancelled: number };
  client: ContractKindRollup;
  subcontract: ContractKindRollup;
  netPosition: number;
}
export async function getContractAnalytics(orgId: string, projectId: string): Promise<ContractAnalytics> {
  return (await apiFetch<{ data: ContractAnalytics }>(`/contracts/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createContract(
  orgId: string,
  input: { projectId: string; title: string; counterparty: string; kind?: string; originalValue?: number; startDate?: string; endDate?: string },
): Promise<Contract> {
  return (await apiFetch<{ data: Contract }>('/contracts', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getContract(orgId: string, id: string): Promise<ContractDetail> {
  return (await apiFetch<{ data: ContractDetail }>(`/contracts/${id}`, orgId)).data;
}
export async function contractAction(orgId: string, id: string, action: 'activate' | 'close' | 'cancel', version: number): Promise<Contract> {
  return (await apiFetch<{ data: Contract }>(`/contracts/${id}/${action}`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}
export async function createChangeOrder(orgId: string, contractId: string, input: { description: string; amount: number }): Promise<ChangeOrder> {
  return (await apiFetch<{ data: ChangeOrder }>(`/contracts/${contractId}/change-orders`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function changeOrderAction(
  orgId: string, coId: string, action: 'submit' | 'approve' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<ChangeOrder> {
  return (await apiFetch<{ data: ChangeOrder }>(`/contracts/change-orders/${coId}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

// --- RA bills / progress billing (phase 5) -------------------------------
export interface RaBill {
  id: string; number: string; contract_id: string; description: string; period_label: string | null;
  gross_amount: string; retention_pct: string; retention_amount: string; net_amount: string;
  gst_rate: string; gst_treatment: string; cgst: string; sgst: string; igst: string; gst_amount: string;
  tds_section: string | null; tds_rate: string; tds_amount: string; net_receivable: string;
  status: string; created_by: string | null; certified_by: string | null; version: number;
}
export interface RaBillDetail { bill: RaBill; taxInvoiceValue: string; contractRevisedValue: string; certifiedToDate: string; remainingToCertify: string }

export async function listRaBills(orgId: string, projectId: string): Promise<RaBill[]> {
  return (await apiFetch<{ data: RaBill[] }>(`/ra-bills?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export interface RaBillAnalytics {
  total: number;
  byStatus: { draft: number; submitted: number; certified: number; rejected: number };
  certifiedGross: number;
  certifiedReceivable: number;
  retentionHeld: number;
  submittedGross: number;
  draftGross: number;
}
export async function getRaBillAnalytics(orgId: string, projectId: string): Promise<RaBillAnalytics> {
  return (await apiFetch<{ data: RaBillAnalytics }>(`/ra-bills/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createRaBill(
  orgId: string, contractId: string,
  input: {
    description: string; periodLabel?: string; grossAmount: number; retentionPct?: number;
    gstRate?: number; gstTreatment?: 'none' | 'intra' | 'inter'; tdsSection?: string; tdsRate?: number;
  },
): Promise<RaBill> {
  return (await apiFetch<{ data: RaBill }>(`/ra-bills/contracts/${contractId}`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getRaBill(orgId: string, id: string): Promise<RaBillDetail> {
  return (await apiFetch<{ data: RaBillDetail }>(`/ra-bills/${id}`, orgId)).data;
}
export async function raBillAction(
  orgId: string, id: string, action: 'submit' | 'certify' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<RaBill> {
  return (await apiFetch<{ data: RaBill }>(`/ra-bills/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

// --- Client receipts (phase 5) -------------------------------------------
export interface Receipt {
  id: string; number: string; ra_bill_id: string; amount: string; method: string;
  reference: string | null; status: string; created_by: string | null; approved_by: string | null; version: number;
}
export interface Settlement { netAmount: string; received: string; outstanding: string; receipts: Receipt[] }
export interface ReceiptAnalytics {
  total: number;
  byStatus: { draft: number; submitted: number; approved: number; rejected: number };
  collected: number;
  pendingApproval: number;
  draftValue: number;
  byMethod: { method: string; amount: number; count: number }[];
}

export async function listReceipts(orgId: string, projectId: string): Promise<Receipt[]> {
  return (await apiFetch<{ data: Receipt[] }>(`/receipts?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getReceiptAnalytics(orgId: string, projectId: string): Promise<ReceiptAnalytics> {
  return (await apiFetch<{ data: ReceiptAnalytics }>(`/receipts/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getBillSettlement(orgId: string, raBillId: string): Promise<Settlement> {
  return (await apiFetch<{ data: Settlement }>(`/receipts/bills/${raBillId}`, orgId)).data;
}
export async function createReceipt(
  orgId: string, raBillId: string, input: { amount: number; method?: string; reference?: string; receivedOn?: string },
): Promise<Receipt> {
  return (await apiFetch<{ data: Receipt }>(`/receipts/bills/${raBillId}`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function receiptAction(
  orgId: string, id: string, action: 'submit' | 'approve' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<Receipt> {
  return (await apiFetch<{ data: Receipt }>(`/receipts/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

// --- Contractor (subcontractor) bills (phase 5) --------------------------
export interface ContractorBill {
  id: string; number: string; vendor_id: string; contract_id: string | null; description: string; period_label: string | null;
  gross_amount: string; retention_pct: string; retention_amount: string; net_amount: string;
  gst_rate: string; gst_treatment: string; cgst: string; sgst: string; igst: string; gst_amount: string;
  tds_section: string | null; tds_rate: string; tds_amount: string; net_payable: string;
  status: string; created_by: string | null; certified_by: string | null; version: number;
}
export interface ContractorBillDetail {
  bill: ContractorBill; grossInclGst: string;
  contractRevisedValue: string | null; certifiedToDate: string | null; remainingToCertify: string | null;
}

export interface ContractorBillAnalytics {
  total: number;
  byStatus: { draft: number; submitted: number; certified: number; rejected: number };
  certifiedGross: number;
  certifiedPayable: number;
  retentionHeld: number;
  submittedGross: number;
  draftGross: number;
}

export async function listContractorBills(orgId: string, projectId: string): Promise<ContractorBill[]> {
  return (await apiFetch<{ data: ContractorBill[] }>(`/contractor-bills?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getContractorBillAnalytics(orgId: string, projectId: string): Promise<ContractorBillAnalytics> {
  return (await apiFetch<{ data: ContractorBillAnalytics }>(`/contractor-bills/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createContractorBill(
  orgId: string, projectId: string,
  input: {
    vendorId: string; contractId?: string; description: string; periodLabel?: string; grossAmount: number; retentionPct?: number;
    gstRate?: number; gstTreatment?: 'none' | 'intra' | 'inter'; tdsSection?: string; tdsRate?: number;
  },
): Promise<ContractorBill> {
  return (await apiFetch<{ data: ContractorBill }>(`/contractor-bills/projects/${projectId}`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getContractorBill(orgId: string, id: string): Promise<ContractorBillDetail> {
  return (await apiFetch<{ data: ContractorBillDetail }>(`/contractor-bills/${id}`, orgId)).data;
}
export async function contractorBillAction(
  orgId: string, id: string, action: 'submit' | 'certify' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<ContractorBill> {
  return (await apiFetch<{ data: ContractorBill }>(`/contractor-bills/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}
export interface ContractorBillPayment {
  id: string; number: string; contractor_bill_id: string; amount: string; method: string;
  reference: string | null; status: string; created_by: string | null; approved_by: string | null; version: number;
}
export interface ContractorBillSettlement { netPayable: string; paid: string; outstanding: string; payments: ContractorBillPayment[] }

export async function getContractorBillSettlement(orgId: string, billId: string): Promise<ContractorBillSettlement> {
  return (await apiFetch<{ data: ContractorBillSettlement }>(`/contractor-bills/${billId}/settlement`, orgId)).data;
}
export async function createContractorBillPayment(
  orgId: string, billId: string, input: { amount: number; method?: string; reference?: string; paidOn?: string },
): Promise<ContractorBillPayment> {
  return (await apiFetch<{ data: ContractorBillPayment }>(`/contractor-bills/${billId}/payments`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function contractorBillPaymentAction(
  orgId: string, id: string, action: 'submit' | 'approve' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<ContractorBillPayment> {
  return (await apiFetch<{ data: ContractorBillPayment }>(`/contractor-bills/payments/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

// --- Estimates / BOQ (phase 5) -------------------------------------------
export interface Estimate {
  id: string; number: string; title: string; status: string;
  created_by: string | null; approved_by: string | null; version: number; total?: string;
}
export interface EstimateItem { id: string; description: string; unit: string; quantity: string; rate: string; amount: string }
export interface EstimateDetail { estimate: Estimate; items: EstimateItem[]; total: string }

export interface EstimateAnalytics {
  total: number;
  byStatus: { draft: number; submitted: number; approved: number; rejected: number };
  approvedValue: number;
  submittedValue: number;
  draftValue: number;
}

export async function listEstimates(orgId: string, projectId: string): Promise<Estimate[]> {
  return (await apiFetch<{ data: Estimate[] }>(`/estimates?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function getEstimateAnalytics(orgId: string, projectId: string): Promise<EstimateAnalytics> {
  return (await apiFetch<{ data: EstimateAnalytics }>(`/estimates/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function createEstimate(
  orgId: string, input: { projectId: string; title: string; items?: { description: string; unit?: string; quantity: number; rate: number }[] },
): Promise<EstimateDetail> {
  return (await apiFetch<{ data: EstimateDetail }>('/estimates', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getEstimate(orgId: string, id: string): Promise<EstimateDetail> {
  return (await apiFetch<{ data: EstimateDetail }>(`/estimates/${id}`, orgId)).data;
}
export async function addEstimateItem(
  orgId: string, estimateId: string, input: { description: string; unit?: string; quantity: number; rate: number },
): Promise<EstimateItem> {
  return (await apiFetch<{ data: EstimateItem }>(`/estimates/${estimateId}/items`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function removeEstimateItem(orgId: string, itemId: string): Promise<void> {
  await apiFetch(`/estimates/items/${itemId}`, orgId, { method: 'DELETE' });
}
export async function estimateAction(
  orgId: string, id: string, action: 'submit' | 'approve' | 'reject', version: number, body?: { rejectReason?: string },
): Promise<Estimate> {
  return (await apiFetch<{ data: Estimate }>(`/estimates/${id}/${action}`, orgId, {
    method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'if-match': String(version) },
  })).data;
}

// --- Cost and building rules for a design --------------------------------
export type FloorUse = 'homes' | 'shops' | 'parking' | 'basement';
export interface BuildingInput {
  city: string; areaType: 'other' | 'continuous' | 'ews'; plotAreaSqm: number; plotWidthM?: number; plotDepthM?: number;
  roadWidthM: number; heightM: number; homes: number; floors: { name: string; use: FloorUse; areaSqm: number }[];
  frontM?: number; rearM?: number; leftM?: number; rightM?: number; cars: number; twoWheelers: number; hasSewer: boolean;
  guidelinePerSqm?: number; quality: 'basic' | 'standard' | 'premium'; lifts: number; compoundWall: boolean;
  startMonth?: string; months?: number; ownMoney?: number; loanRatePct?: number; loanYears?: number;
}
export interface BuildingCity { key: string; name: string; cma: boolean; feePerSqft: number | null; costIndex: number; costIndexKnown: boolean }
export type CheckStatus = 'ok' | 'fix' | 'confirm' | 'include';
export interface RuleCheck { key: string; title: string; status: CheckStatus; detail: string; rule: string }
export interface BuildingResult {
  rules: {
    verdict: 'ok' | 'fix' | 'confirm'; authority: string; checks: RuleCheck[]; siteChecks: string[];
    fsi: { used: number; normal: number; maxFloorAreaSqm: number }; notice: string;
  };
  cost: {
    total: number; lowTotal: number; highTotal: number; perSqft: number; builtUpSqft: number;
    buildingTotal: number; extrasTotal: number; chargesTotal: number;
    lines: { group: 'building' | 'extras' | 'charges'; label: string; unit: string; quantity: number; rate: number; amount: number }[];
    materials: { label: string; unit: string; quantity: number; rate: number; amount: number }[];
    notIncluded: string[];
  };
  timeline: {
    months: number; suggestedMonths: number; work: { label: string; from: number; to: number; amount: number }[];
    payments: { month: number; amount: number; cumulative: number; loan: number }[]; peak: { month: number; amount: number };
    loan: { amount: number; emi: number; years: number; ratePct: number; interestWhileBuilding: number; totalInterest: number } | null;
  };
  finishes: Record<BuildingInput['quality'], number>;
}
export interface BuildingRate { key: string; label: string; unit: string; group: 'building' | 'extras' | 'charges' | 'materials'; starting: number; value: number; custom: boolean }
export interface BuildingPlan {
  id: string; project_id: string; name: string; input: BuildingInput; drawing_id: string | null; drawing_number: string | null; drawing_revision: string | null;
  design: 'none' | 'waiting' | 'current' | 'changed'; estimate_id: string | null; estimate_number: string | null; version: number;
  updated_at: string; total?: number; verdict?: 'ok' | 'fix' | 'confirm';
  summary?: {
    perSqft: number; builtUpSqft: number; buildingTotal: number; extrasTotal: number; chargesTotal: number;
    fsiUsed: number; fsiNormal: number; months: number; rulesBroken: string[];
  };
}
export async function listBuildingCities(orgId: string): Promise<BuildingCity[]> {
  return (await apiFetch<{ data: BuildingCity[] }>('/building/cities', orgId)).data;
}
export async function getBuildingRates(orgId: string, city: string): Promise<BuildingRate[]> {
  return (await apiFetch<{ data: BuildingRate[] }>(`/building/rates?city=${encodeURIComponent(city)}`, orgId)).data;
}
export async function saveBuildingRates(orgId: string, city: string, rates: Record<string, number>): Promise<BuildingRate[]> {
  return (await apiFetch<{ data: BuildingRate[] }>('/building/rates', orgId, { method: 'PUT', body: JSON.stringify({ city, rates }) })).data;
}
export async function calculateBuilding(orgId: string, input: BuildingInput): Promise<BuildingResult> {
  return (await apiFetch<{ data: BuildingResult }>('/building/calculate', orgId, post(input))).data;
}
export async function listBuildingPlans(orgId: string, projectId: string): Promise<BuildingPlan[]> {
  return (await apiFetch<{ data: BuildingPlan[] }>(`/building/plans?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function saveBuildingPlan(
  orgId: string, projectId: string, body: { name: string; drawingId: string | null; input: BuildingInput }, existing?: { id: string; version: number },
): Promise<BuildingPlan> {
  return (await apiFetch<{ data: BuildingPlan }>(existing ? `/building/plans/${existing.id}` : '/building/plans', orgId, existing
    ? { method: 'PUT', body: JSON.stringify(body), headers: { 'if-match': String(existing.version) } }
    : post({ ...body, projectId }))).data;
}
export async function deleteBuildingPlan(orgId: string, id: string): Promise<void> {
  await apiFetch(`/building/plans/${id}`, orgId, { method: 'DELETE' });
}
export async function buildingPlanToEstimate(orgId: string, id: string): Promise<EstimateDetail> {
  return (await apiFetch<{ data: EstimateDetail }>(`/building/plans/${id}/estimate`, orgId, post())).data;
}

// --- Government permits ---------------------------------------------------
export type PermitStage = 'before' | 'during' | 'finish';
export type PermitStatus = 'todo' | 'applied' | 'granted' | 'rejected' | 'not_needed';
export interface Permit {
  id: string; project_id: string; key: string | null; stage: PermitStage; title: string; authority: string; why: string; certain: boolean;
  status: PermitStatus; documents: { name: string; done: boolean }[]; reference_no: string | null; due_on: string | null; applied_on: string | null;
  granted_on: string | null; expires_on: string | null; fee: number | null; note: string | null; version: number;
  alert: 'overdue' | 'due_soon' | 'expired' | 'expiring' | null; days: number | null;
}
export interface PermitChange {
  status: PermitStatus; documents: { name: string; done: boolean }[]; referenceNo: string | null; dueOn: string | null; appliedOn: string | null;
  grantedOn: string | null; expiresOn: string | null; fee: number | null; note: string | null;
}
const permits = async (orgId: string, path: string, init?: RequestInit): Promise<Permit[]> => (await apiFetch<{ data: Permit[] }>(`/permits${path}`, orgId, init)).data;
export const listPermits = (orgId: string, projectId: string) => permits(orgId, `?projectId=${encodeURIComponent(projectId)}`);
/** Adds the approvals the project needs. Ones already listed are left alone. */
export const startPermits = (orgId: string, projectId: string, planId: string | null) => permits(orgId, '/start', post({ projectId, planId }));
export const addPermit = (orgId: string, input: { projectId: string; title: string; authority: string; stage: PermitStage }) => permits(orgId, '', post(input));
export const savePermit = (orgId: string, p: Permit, change: PermitChange) =>
  permits(orgId, `/${p.id}`, { method: 'PUT', body: JSON.stringify(change), headers: { 'if-match': String(p.version) } });
export const deletePermit = (orgId: string, id: string) => permits(orgId, `/${id}`, { method: 'DELETE' });

// --- Resource / Gantt planning (phase 5) ---------------------------------
export interface Activity {
  id: string; project_id: string; parent_id: string | null; wbs_code: string | null; name: string;
  duration_days: number; is_milestone: boolean; percent_complete: string; status: string;
  actual_start: string | null; actual_finish: string | null; baseline_start: string | null; baseline_finish: string | null;
  sort_order: number; version: number;
}
export interface ScheduleActivity extends Activity {
  earlyStart: number; earlyFinish: number; lateStart: number; lateFinish: number;
  totalFloat: number; critical: boolean; startDate: string | null; finishDate: string | null;
}
export interface ScheduleDependency { id: string; predecessor_id: string; successor_id: string; dep_type: string; lag_days: number }
export interface Schedule {
  projectDurationDays: number; startDate: string | null; finishDate: string | null; hasCycle: boolean;
  percentComplete: string; plannedCost: string; criticalPath: string[];
  activities: ScheduleActivity[]; dependencies: ScheduleDependency[];
}
export interface ActivityResource {
  id: string; activity_id: string; resource_type: string; name: string;
  user_id: string | null; vendor_id: string | null; units: string; rate: string; planned_cost: string; version: number;
}

export async function getSchedule(orgId: string, projectId: string, start?: string): Promise<Schedule> {
  const q = start ? `?start=${encodeURIComponent(start)}` : '';
  return (await apiFetch<{ data: Schedule }>(`/planning/projects/${projectId}/schedule${q}`, orgId)).data;
}
export async function createActivity(
  orgId: string, projectId: string,
  input: { name: string; wbsCode?: string; parentId?: string; durationDays?: number; isMilestone?: boolean; sortOrder?: number },
): Promise<Activity> {
  return (await apiFetch<{ data: Activity }>(`/planning/projects/${projectId}/activities`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function updateActivity(
  orgId: string, id: string, version: number,
  patch: { name?: string; wbsCode?: string; durationDays?: number; isMilestone?: boolean; percentComplete?: number; status?: 'not_started' | 'in_progress' | 'completed'; actualStart?: string; actualFinish?: string; sortOrder?: number },
): Promise<Activity> {
  return (await apiFetch<{ data: Activity }>(`/planning/activities/${id}`, orgId, { method: 'PATCH', body: JSON.stringify(patch), headers: { 'if-match': String(version) } })).data;
}
export async function deleteActivity(orgId: string, id: string): Promise<void> {
  await apiFetch(`/planning/activities/${id}`, orgId, { method: 'DELETE' });
}
export async function addDependency(
  orgId: string, projectId: string, input: { predecessorId: string; successorId: string; type?: 'FS' | 'SS' | 'FF' | 'SF'; lagDays?: number },
): Promise<ScheduleDependency> {
  return (await apiFetch<{ data: ScheduleDependency }>(`/planning/projects/${projectId}/dependencies`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function removeDependency(orgId: string, id: string): Promise<void> {
  await apiFetch(`/planning/dependencies/${id}`, orgId, { method: 'DELETE' });
}
export async function listActivityResources(orgId: string, activityId: string): Promise<ActivityResource[]> {
  return (await apiFetch<{ data: ActivityResource[] }>(`/planning/activities/${activityId}/resources`, orgId)).data;
}
export async function addActivityResource(
  orgId: string, activityId: string,
  input: { resourceType: 'labor' | 'equipment' | 'material' | 'subcontractor'; name: string; units?: number; rate?: number; userId?: string; vendorId?: string },
): Promise<ActivityResource> {
  return (await apiFetch<{ data: ActivityResource }>(`/planning/activities/${activityId}/resources`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function removeActivityResource(orgId: string, id: string): Promise<void> {
  await apiFetch(`/planning/resources/${id}`, orgId, { method: 'DELETE' });
}
export async function setScheduleBaseline(orgId: string, projectId: string, startDate: string): Promise<{ baselined: number; startDate: string }> {
  return (await apiFetch<{ data: { baselined: number; startDate: string } }>(`/planning/projects/${projectId}/baseline`, orgId, { method: 'POST', body: JSON.stringify({ startDate }) })).data;
}

// --- Submittals (phase 3 — document management) --------------------------
export interface Submittal {
  id: string; project_id: string; number: string; title: string; spec_section: string | null;
  submittal_type: string; status: string; ball_in_court: string | null; required_by: string | null;
  current_revision_id: string | null; created_by: string | null; version: number; created_at: string;
}
export interface SubmittalRevision {
  id: string; submittal_id: string; revision: string; media_asset_id: string | null; notes: string | null;
  status: string; disposition: string | null; review_notes: string | null;
  submitted_by: string | null; reviewed_by: string | null; version: number; created_at: string;
}
export interface SubmittalDetail { submittal: Submittal; revisions: SubmittalRevision[]; latestDisposition: string | null }
export interface SubmittalWorklistItem {
  id: string;
  number: string;
  title: string;
  projectId: string;
  submittalType: string;
  ballInCourt: string | null;
  state: 'overdue' | 'due_soon';
  requiredBy: string;
  daysRemaining: number;
}

export async function listSubmittals(orgId: string, projectId: string): Promise<Submittal[]> {
  return (await apiFetch<{ data: Submittal[] }>(`/submittals?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function listSubmittalReviewDue(
  orgId: string,
  opts: { projectId?: string; scope?: string } = {},
): Promise<SubmittalWorklistItem[]> {
  const qs = new URLSearchParams();
  if (opts.projectId) qs.set('projectId', opts.projectId);
  if (opts.scope) qs.set('scope', opts.scope);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return (await apiFetch<{ data: SubmittalWorklistItem[] }>(`/submittals/review-due${suffix}`, orgId)).data;
}
export async function createSubmittal(
  orgId: string,
  input: { projectId: string; title: string; specSection?: string; submittalType?: 'shop_drawing' | 'product_data' | 'samples' | 'mockup' | 'other'; ballInCourt?: string; requiredBy?: string },
): Promise<Submittal> {
  return (await apiFetch<{ data: Submittal }>('/submittals', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getSubmittal(orgId: string, id: string): Promise<SubmittalDetail> {
  return (await apiFetch<{ data: SubmittalDetail }>(`/submittals/${id}`, orgId)).data;
}
export async function addSubmittalRevision(
  orgId: string, submittalId: string, input: { mediaAssetId?: string; notes?: string },
): Promise<SubmittalRevision> {
  return (await apiFetch<{ data: SubmittalRevision }>(`/submittals/${submittalId}/revisions`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function submitSubmittalRevision(orgId: string, revisionId: string, version: number): Promise<SubmittalRevision> {
  return (await apiFetch<{ data: SubmittalRevision }>(`/submittals/revisions/${revisionId}/submit`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}
export async function reviewSubmittalRevision(
  orgId: string, revisionId: string, version: number,
  input: { disposition: 'approved' | 'approved_as_noted' | 'revise_and_resubmit' | 'rejected'; reviewNotes?: string },
): Promise<SubmittalRevision> {
  return (await apiFetch<{ data: SubmittalRevision }>(`/submittals/revisions/${revisionId}/review`, orgId, { method: 'POST', body: JSON.stringify(input), headers: { 'if-match': String(version) } })).data;
}

// --- Non-conformance reports (NCRs) (phase 3 — quality) ------------------
export interface Ncr {
  id: string; project_id: string; number: string; title: string; description: string;
  severity: string; source: string; inspection_id: string | null; media_asset_id: string | null;
  raised_by: string | null; assignee_id: string | null; root_cause: string | null; disposition: string | null;
  corrective_action: string | null; preventive_action: string | null; due_date: string | null;
  status: string; resolved_by: string | null; verified_by: string | null; closed_by: string | null;
  version: number; created_at: string;
}

export interface NcrWorklistItem {
  id: string;
  number: string;
  title: string;
  projectId: string;
  severity: string | null;
  assigneeId: string | null;
  state: 'overdue' | 'due_soon';
  dueDate: string;
  daysRemaining: number;
}

export async function listNcrs(orgId: string, projectId: string): Promise<Ncr[]> {
  return (await apiFetch<{ data: Ncr[] }>(`/ncrs?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function listNcrCloseDue(
  orgId: string,
  opts: { projectId?: string; scope?: string } = {},
): Promise<NcrWorklistItem[]> {
  const qs = new URLSearchParams();
  if (opts.projectId) qs.set('projectId', opts.projectId);
  if (opts.scope) qs.set('scope', opts.scope);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return (await apiFetch<{ data: NcrWorklistItem[] }>(`/ncrs/close-due${suffix}`, orgId)).data;
}
export async function createNcr(
  orgId: string,
  input: { projectId: string; title: string; description: string; severity?: 'minor' | 'major' | 'critical'; source?: 'inspection' | 'survey' | 'audit' | 'observation' | 'other'; assigneeId?: string; dueDate?: string },
): Promise<Ncr> {
  return (await apiFetch<{ data: Ncr }>('/ncrs', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function getNcr(orgId: string, id: string): Promise<Ncr> {
  return (await apiFetch<{ data: Ncr }>(`/ncrs/${id}`, orgId)).data;
}
export async function updateNcr(
  orgId: string, id: string, version: number,
  patch: {
    title?: string; description?: string; severity?: 'minor' | 'major' | 'critical';
    status?: 'open' | 'in_progress' | 'resolved' | 'verified' | 'closed';
    assigneeId?: string; disposition?: 'rework' | 'repair' | 'use_as_is' | 'scrap' | 'reject';
    rootCause?: string; correctiveAction?: string; preventiveAction?: string; dueDate?: string;
  },
): Promise<Ncr> {
  return (await apiFetch<{ data: Ncr }>(`/ncrs/${id}`, orgId, { method: 'PATCH', body: JSON.stringify(patch), headers: { 'if-match': String(version) } })).data;
}

// --- Asset & warranty register (phase 7) ---------------------------------
export interface Asset {
  id: string; project_id: string; tag: string; name: string; category: string;
  location: string | null; manufacturer: string | null; model: string | null; serial_no: string | null;
  commissioned_at: string | null; warranty_start: string | null; warranty_end: string | null;
  defect_liability_until: string | null; status: string; notes: string | null; version: number; created_at: string;
}
export interface AssetCoverage {
  within_warranty_now: boolean; within_dlp_now: boolean;
  warranty_days_left: number | null; dlp_days_left: number | null;
}
export interface AssetDefect {
  id: string; asset_id: string; title: string; description: string | null; severity: string; status: string;
  within_warranty: boolean; within_dlp: boolean; reported_at: string; reported_by: string | null;
  resolution: string | null; resolved_at: string | null; resolved_by: string | null;
  closed_at: string | null; closed_by: string | null; version: number;
}
export interface AssetDetail { asset: Asset; coverage: AssetCoverage; defects: AssetDefect[] }

export async function listAssets(orgId: string, projectId?: string, status?: string): Promise<Asset[]> {
  const qs = new URLSearchParams();
  if (projectId) qs.set('projectId', projectId);
  if (status) qs.set('status', status);
  const q = qs.toString();
  return (await apiFetch<{ data: Asset[] }>(`/assets${q ? `?${q}` : ''}`, orgId)).data;
}

export async function getAsset(orgId: string, id: string): Promise<AssetDetail> {
  return (await apiFetch<{ data: AssetDetail }>(`/assets/${id}`, orgId)).data;
}
export interface AssetAnalytics {
  totalAssets: number;
  active: number;
  decommissioned: number;
  underWarranty: number;
  warrantyExpiringSoon: number;
  inDlp: number;
  dlpExpiringSoon: number;
  defectsTotal: number;
  openDefects: number;
  openSerious: number;
  recoverableOpenDefects: number;
}
export async function getAssetAnalytics(orgId: string, projectId: string): Promise<AssetAnalytics> {
  return (await apiFetch<{ data: AssetAnalytics }>(`/assets/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}

export async function createAsset(
  orgId: string,
  input: {
    projectId: string; name: string; category?: string; location?: string;
    manufacturer?: string; model?: string; serialNo?: string;
    commissionedAt?: string; warrantyStart?: string; warrantyEnd?: string; defectLiabilityUntil?: string; notes?: string;
  },
): Promise<Asset> {
  return (await apiFetch<{ data: Asset }>('/assets', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function decommissionAsset(orgId: string, id: string, version: number): Promise<Asset> {
  return (await apiFetch<{ data: Asset }>(`/assets/${id}/decommission`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function raiseAssetDefect(
  orgId: string, assetId: string, input: { title: string; description?: string; severity?: string },
): Promise<AssetDefect> {
  return (await apiFetch<{ data: AssetDefect }>(`/assets/${assetId}/defects`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function acknowledgeAssetDefect(orgId: string, defectId: string, version: number): Promise<AssetDefect> {
  return (await apiFetch<{ data: AssetDefect }>(`/assets/defects/${defectId}/acknowledge`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function resolveAssetDefect(orgId: string, defectId: string, version: number, resolution: string): Promise<AssetDefect> {
  return (await apiFetch<{ data: AssetDefect }>(`/assets/defects/${defectId}/resolve`, orgId, { method: 'POST', body: JSON.stringify({ resolution }), headers: { 'if-match': String(version) } })).data;
}

export async function closeAssetDefect(orgId: string, defectId: string, version: number): Promise<AssetDefect> {
  return (await apiFetch<{ data: AssetDefect }>(`/assets/defects/${defectId}/close`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function mintAssetQr(orgId: string, assetId: string): Promise<{ token: string }> {
  return (await apiFetch<{ data: { token: string } }>(`/assets/${assetId}/qr`, orgId, { method: 'POST' })).data;
}

export async function revokeAssetQr(orgId: string, assetId: string): Promise<{ revoked: true }> {
  return (await apiFetch<{ data: { revoked: true } }>(`/assets/${assetId}/qr`, orgId, { method: 'DELETE' })).data;
}

// --- Planned preventive maintenance (PPM) (phase 7) ----------------------
export interface MaintenanceSchedule {
  id: string;
  asset_id: string;
  code: string;
  title: string;
  instructions: string | null;
  frequency_days: number;
  next_due: string;
  status: string;
  version: number;
  created_at: string;
}
export interface WorkOrder {
  id: string;
  schedule_id: string | null;
  asset_id: string;
  code: string;
  title: string;
  due_date: string;
  status: string;
  notes: string | null;
  completed_at: string | null;
  completed_by: string | null;
  verified_at: string | null;
  verified_by: string | null;
  version: number;
  created_at: string;
}
export interface ScheduleDetail { schedule: MaintenanceSchedule; workOrders: WorkOrder[] }

export async function listSchedules(orgId: string, assetId?: string, status?: string): Promise<MaintenanceSchedule[]> {
  const p = new URLSearchParams();
  if (assetId) p.set('assetId', assetId);
  if (status) p.set('status', status);
  const q = p.toString();
  return (await apiFetch<{ data: MaintenanceSchedule[] }>(`/maintenance/schedules${q ? `?${q}` : ''}`, orgId)).data;
}

export async function getMaintenanceSchedule(orgId: string, id: string): Promise<ScheduleDetail> {
  return (await apiFetch<{ data: ScheduleDetail }>(`/maintenance/schedules/${id}`, orgId)).data;
}

export async function createSchedule(
  orgId: string,
  input: { assetId: string; title: string; instructions?: string; frequencyDays: number; firstDue: string },
): Promise<MaintenanceSchedule> {
  return (await apiFetch<{ data: MaintenanceSchedule }>('/maintenance/schedules', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function pauseSchedule(orgId: string, id: string, version: number): Promise<MaintenanceSchedule> {
  return (await apiFetch<{ data: MaintenanceSchedule }>(`/maintenance/schedules/${id}/pause`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function resumeSchedule(orgId: string, id: string, version: number): Promise<MaintenanceSchedule> {
  return (await apiFetch<{ data: MaintenanceSchedule }>(`/maintenance/schedules/${id}/resume`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function runMaintenance(orgId: string): Promise<{ created: WorkOrder[] }> {
  return (await apiFetch<{ data: { created: WorkOrder[] } }>('/maintenance/run', orgId, { method: 'POST' })).data;
}

export async function listWorkOrders(
  orgId: string,
  filter: { assetId?: string; status?: string; scheduleId?: string } = {},
): Promise<WorkOrder[]> {
  const p = new URLSearchParams();
  if (filter.assetId) p.set('assetId', filter.assetId);
  if (filter.status) p.set('status', filter.status);
  if (filter.scheduleId) p.set('scheduleId', filter.scheduleId);
  const q = p.toString();
  return (await apiFetch<{ data: WorkOrder[] }>(`/maintenance/work-orders${q ? `?${q}` : ''}`, orgId)).data;
}

export interface MaintenanceCompliance {
  total: number;
  open: number;
  done: number;
  cancelled: number;
  overdue: number;
  dueSoon: number;
  completionRate: number | null;
  onTimeRate: number | null;
  byStatus: { open: number; completed: number; verified: number; cancelled: number };
}
export async function getMaintenanceCompliance(orgId: string, assetId?: string): Promise<MaintenanceCompliance> {
  const q = assetId ? `?assetId=${encodeURIComponent(assetId)}` : '';
  return (await apiFetch<{ data: MaintenanceCompliance }>(`/maintenance/work-orders/compliance${q}`, orgId)).data;
}

export async function completeWorkOrder(orgId: string, id: string, version: number, notes: string): Promise<WorkOrder> {
  return (await apiFetch<{ data: WorkOrder }>(`/maintenance/work-orders/${id}/complete`, orgId, { method: 'POST', body: JSON.stringify({ notes }), headers: { 'if-match': String(version) } })).data;
}

export async function verifyWorkOrder(orgId: string, id: string, version: number): Promise<WorkOrder> {
  return (await apiFetch<{ data: WorkOrder }>(`/maintenance/work-orders/${id}/verify`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function cancelWorkOrder(orgId: string, id: string, version: number): Promise<WorkOrder> {
  return (await apiFetch<{ data: WorkOrder }>(`/maintenance/work-orders/${id}/cancel`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

// --- Project handover packages (phase 7) ---------------------------------
export interface HandoverPackage {
  id: string;
  project_id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  issued_at: string | null;
  issued_by: string | null;
  accepted_at: string | null;
  accepted_by: string | null;
  rejection_reason: string | null;
  signed_by_name: string | null;
  version: number;
  created_at: string;
}
export interface HandoverItem {
  id: string;
  package_id: string;
  item_type: string;
  ref_id: string | null;
  title: string;
  notes: string | null;
  created_at: string;
}
export interface HandoverDetail { package: HandoverPackage; items: HandoverItem[] }

export interface HandoverAnalytics {
  total: number;
  byStatus: { draft: number; issued: number; accepted: number; rejected: number };
  inPreparation: number;
  awaitingAcceptance: number;
  accepted: number;
  rejected: number;
  acceptanceRate: number | null;
}
export async function getHandoverAnalytics(orgId: string, projectId: string): Promise<HandoverAnalytics> {
  return (await apiFetch<{ data: HandoverAnalytics }>(`/handover/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}
export async function listHandover(orgId: string, projectId?: string, status?: string): Promise<HandoverPackage[]> {
  const p = new URLSearchParams();
  if (projectId) p.set('projectId', projectId);
  if (status) p.set('status', status);
  const q = p.toString();
  return (await apiFetch<{ data: HandoverPackage[] }>(`/handover${q ? `?${q}` : ''}`, orgId)).data;
}

export async function getHandover(orgId: string, id: string): Promise<HandoverDetail> {
  return (await apiFetch<{ data: HandoverDetail }>(`/handover/${id}`, orgId)).data;
}

export async function createHandover(
  orgId: string,
  input: { projectId: string; title: string; description?: string },
): Promise<HandoverPackage> {
  return (await apiFetch<{ data: HandoverPackage }>('/handover', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function addHandoverItem(
  orgId: string,
  packageId: string,
  input: { itemType: string; refId?: string; title: string; notes?: string },
): Promise<HandoverItem> {
  return (await apiFetch<{ data: HandoverItem }>(`/handover/${packageId}/items`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function removeHandoverItem(orgId: string, packageId: string, itemId: string): Promise<void> {
  await apiFetch(`/handover/${packageId}/items/${itemId}`, orgId, { method: 'DELETE' });
}

export async function issueHandover(orgId: string, id: string, version: number): Promise<HandoverPackage> {
  return (await apiFetch<{ data: HandoverPackage }>(`/handover/${id}/issue`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function acceptHandover(orgId: string, id: string, version: number): Promise<HandoverPackage> {
  return (await apiFetch<{ data: HandoverPackage }>(`/handover/${id}/accept`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function rejectHandover(orgId: string, id: string, version: number, reason: string): Promise<HandoverPackage> {
  return (await apiFetch<{ data: HandoverPackage }>(`/handover/${id}/reject`, orgId, { method: 'POST', body: JSON.stringify({ reason }), headers: { 'if-match': String(version) } })).data;
}

export async function reopenHandover(orgId: string, id: string, version: number): Promise<HandoverPackage> {
  return (await apiFetch<{ data: HandoverPackage }>(`/handover/${id}/reopen`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function createHandoverShare(orgId: string, id: string): Promise<{ token: string; expiresAt: string }> {
  return (await apiFetch<{ data: { token: string; expiresAt: string } }>(`/handover/${id}/share`, orgId, { method: 'POST' })).data;
}

export async function revokeHandoverShare(orgId: string, id: string): Promise<void> {
  await apiFetch(`/handover/${id}/share`, orgId, { method: 'DELETE' });
}

// --- Meeting minutes & action items (phase 7) ----------------------------
export interface Meeting {
  id: string;
  project_id: string;
  code: string;
  title: string;
  meeting_date: string;
  location: string | null;
  status: string;
  agenda: string | null;
  attendees: string | null;
  issued_at: string | null;
  issued_by: string | null;
  version: number;
  created_at: string;
}
export interface ActionItem {
  id: string;
  meeting_id: string;
  seq: number;
  description: string;
  assignee: string | null;
  due_date: string | null;
  status: string;
  closed_at: string | null;
  closed_by: string | null;
  created_at: string;
}
export interface MeetingDetail { meeting: Meeting; actionItems: ActionItem[] }

export async function listMeetings(orgId: string, projectId?: string, status?: string): Promise<Meeting[]> {
  const p = new URLSearchParams();
  if (projectId) p.set('projectId', projectId);
  if (status) p.set('status', status);
  const q = p.toString();
  return (await apiFetch<{ data: Meeting[] }>(`/meetings${q ? `?${q}` : ''}`, orgId)).data;
}

export async function getMeeting(orgId: string, id: string): Promise<MeetingDetail> {
  return (await apiFetch<{ data: MeetingDetail }>(`/meetings/${id}`, orgId)).data;
}
export interface AssigneeLoad { assignee: string; open: number; overdue: number }
export interface MeetingActionAnalytics {
  total: number;
  open: number;
  done: number;
  cancelled: number;
  overdue: number;
  dueSoon: number;
  completionRate: number | null;
  byAssignee: AssigneeLoad[];
}
export async function getMeetingActionAnalytics(orgId: string, projectId: string): Promise<MeetingActionAnalytics> {
  return (await apiFetch<{ data: MeetingActionAnalytics }>(`/meetings/action-items/analytics?projectId=${encodeURIComponent(projectId)}`, orgId)).data;
}

export async function createMeeting(
  orgId: string,
  input: { projectId: string; title: string; meetingDate: string; location?: string; agenda?: string; attendees?: string },
): Promise<Meeting> {
  return (await apiFetch<{ data: Meeting }>('/meetings', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function issueMeeting(orgId: string, id: string, version: number): Promise<Meeting> {
  return (await apiFetch<{ data: Meeting }>(`/meetings/${id}/issue`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function reopenMeeting(orgId: string, id: string, version: number): Promise<Meeting> {
  return (await apiFetch<{ data: Meeting }>(`/meetings/${id}/reopen`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function addActionItem(
  orgId: string,
  meetingId: string,
  input: { description: string; assignee?: string; dueDate?: string },
): Promise<ActionItem> {
  return (await apiFetch<{ data: ActionItem }>(`/meetings/${meetingId}/actions`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function setActionStatus(orgId: string, meetingId: string, itemId: string, status: string): Promise<ActionItem> {
  return (await apiFetch<{ data: ActionItem }>(`/meetings/${meetingId}/actions/${itemId}/status`, orgId, { method: 'POST', body: JSON.stringify({ status }) })).data;
}

export async function removeActionItem(orgId: string, meetingId: string, itemId: string): Promise<void> {
  await apiFetch(`/meetings/${meetingId}/actions/${itemId}`, orgId, { method: 'DELETE' });
}

// --- Portfolio dashboard (phase 7) ---------------------------------------
export interface PortfolioProjectRollup {
  projectId: string;
  projectName: string;
  assets: number;
  assetsActive: number;
  warrantyExpiring: number;
  dlpExpiring: number;
  openDefects: number;
  schedulesActive: number;
  overdueSchedules: number;
  openWorkOrders: number;
  overdueWorkOrders: number;
  handover: { draft: number; issued: number; accepted: number; rejected: number };
  openNcrs: number;
  openIssues: number;
}
export interface PortfolioOverview {
  generatedAt: string;
  horizonDays: number;
  totals: {
    projects: number;
    assets: number;
    assetsActive: number;
    warrantyExpiring: number;
    dlpExpiring: number;
    openDefects: number;
    defectsBySeverity: { critical: number; high: number; medium: number; low: number };
    schedulesActive: number;
    overdueSchedules: number;
    openWorkOrders: number;
    overdueWorkOrders: number;
    handover: { draft: number; issued: number; accepted: number; rejected: number };
    openNcrs: number;
    openIssues: number;
  };
  byProject: PortfolioProjectRollup[];
}

export async function getPortfolioOverview(orgId: string): Promise<PortfolioOverview> {
  return (await apiFetch<{ data: PortfolioOverview }>('/portfolio/overview', orgId)).data;
}

export interface ActionCounts { overdue: number; dueSoon: number }
export interface ProjectActionRollup {
  projectId: string;
  projectName: string;
  rfis: ActionCounts;
  submittals: ActionCounts;
  ncrs: ActionCounts;
  overdue: number;
  dueSoon: number;
}
export interface PortfolioActionItems {
  generatedAt: string;
  totals: { rfis: ActionCounts; submittals: ActionCounts; ncrs: ActionCounts; overdue: number; dueSoon: number };
  byProject: ProjectActionRollup[];
}
export async function getPortfolioActionItems(orgId: string): Promise<PortfolioActionItems> {
  return (await apiFetch<{ data: PortfolioActionItems }>('/portfolio/action-items', orgId)).data;
}

export interface AlertsSummary {
  date: string;
  recipients: { assetManagers: number; ppmPlanners: number };
  subjects: { warrantyExpiring: number; dlpExpiring: number; workOrdersOverdue: number; schedulesOverdue: number; leadFollowUpsDue?: number; budgetOverruns?: number; rfisOverdue?: number; submittalsOverdue?: number; ncrsOverdue?: number };
  notificationsCreated: number;
}

export async function runPortfolioAlerts(orgId: string): Promise<AlertsSummary> {
  return (await apiFetch<{ data: AlertsSummary }>('/portfolio/alerts/run', orgId, { method: 'POST' })).data;
}

// --- Scheduled jobs (phase 7) --------------------------------------------
export interface ScheduledJob {
  id: string;
  kind: string;
  enabled: boolean;
  frequency_hours: number;
  next_run_at: string;
  last_run_at: string | null;
  last_status: string | null;
  version: number;
  created_at: string;
}
export interface JobRun {
  id: string;
  job_id: string | null;
  kind: string;
  status: string;
  detail: Record<string, unknown> | null;
  error: string | null;
  started_at: string;
  finished_at: string;
}
export interface TickResult { jobId: string; kind: string; status: string; detail: Record<string, unknown> | null; error: string | null }

export async function listScheduledJobs(orgId: string): Promise<{ jobs: ScheduledJob[]; recentRuns: JobRun[] }> {
  return (await apiFetch<{ data: { jobs: ScheduledJob[]; recentRuns: JobRun[] } }>('/scheduled-jobs', orgId)).data;
}

export async function upsertScheduledJob(
  orgId: string,
  input: { kind: string; enabled?: boolean; frequencyHours?: number },
): Promise<ScheduledJob> {
  return (await apiFetch<{ data: ScheduledJob }>('/scheduled-jobs', orgId, { method: 'PUT', body: JSON.stringify(input) })).data;
}

export async function tickScheduledJobs(orgId: string): Promise<{ ran: number; results: TickResult[] }> {
  return (await apiFetch<{ data: { ran: number; results: TickResult[] } }>('/scheduled-jobs/tick', orgId, { method: 'POST' })).data;
}

// --- Report snapshots (phase 7) ------------------------------------------
export interface ReportSnapshotPayload {
  generatedAt: string;
  projects: number;
  totals: {
    assets: number;
    openDefects: number;
    overdueWorkOrders: number;
    overdueSchedules: number;
    warrantyExpiring: number;
    dlpExpiring: number;
    openNcrs: number;
    openIssues: number;
    handoverAccepted: number;
  };
  pipeline: { open: number; won: number; lost: number; totalValue: number; totalWeighted: number };
  headline: { attentionItems: number; openDefects: number; pipelineWeighted: number };
}
export interface ReportSnapshot {
  id: string;
  source: string;
  generated_at: string;
  payload: ReportSnapshotPayload;
  created_at: string;
}

export async function listReportSnapshots(orgId: string): Promise<ReportSnapshot[]> {
  return (await apiFetch<{ data: ReportSnapshot[] }>('/reports/snapshots', orgId)).data;
}

export async function captureReportSnapshot(orgId: string): Promise<ReportSnapshot> {
  return (await apiFetch<{ data: ReportSnapshot }>('/reports/snapshots', orgId, { method: 'POST' })).data;
}

// --- Retention settings ----------------------------------------------------
export interface RetentionSettings {
  apiKeyUsageDays: number;
  webhookDeliveryDays: number;
  jobRunDays: number;
  defaults: { apiKeyUsageDays: number; webhookDeliveryDays: number; jobRunDays: number };
}
export async function getRetentionSettings(orgId: string): Promise<RetentionSettings> {
  return (await apiFetch<{ data: RetentionSettings }>('/retention/settings', orgId)).data;
}
export async function updateRetentionSettings(
  orgId: string,
  input: { apiKeyUsageDays?: number; webhookDeliveryDays?: number; jobRunDays?: number },
): Promise<Omit<RetentionSettings, 'defaults'>> {
  return (await apiFetch<{ data: Omit<RetentionSettings, 'defaults'> }>('/retention/settings', orgId, { method: 'PUT', body: JSON.stringify(input) })).data;
}

// --- Webhooks --------------------------------------------------------------
export interface WebhookEndpoint {
  id: string;
  url: string;
  description: string | null;
  event_types: string[];
  enabled: boolean;
  disabled_reason: string | null;
  consecutive_failures: number;
  last_delivery_at: string | null;
  created_at: string;
  version: number;
  secret_hint: string;
}
export interface WebhookDelivery {
  id: string;
  event_type: string;
  resource_type: string | null;
  resource_id: string | null;
  status: string;
  attempts: number;
  last_status_code: number | null;
  last_error: string | null;
  next_attempt_at: string;
  created_at: string;
  delivered_at: string | null;
}
export interface DispatchResult {
  fannedOut: number;
  attempted: number;
  succeeded: number;
  failed: number;
  exhausted: number;
}

export async function listWebhooks(orgId: string): Promise<WebhookEndpoint[]> {
  return (await apiFetch<{ data: WebhookEndpoint[] }>('/webhooks', orgId)).data;
}

export async function getWebhook(
  orgId: string,
  id: string,
  status?: string,
): Promise<{ endpoint: WebhookEndpoint; deliveries: WebhookDelivery[] }> {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return (await apiFetch<{ data: { endpoint: WebhookEndpoint; deliveries: WebhookDelivery[] } }>(`/webhooks/${id}${q}`, orgId)).data;
}

export async function createWebhook(
  orgId: string,
  input: { url: string; description?: string; eventTypes?: string[] },
): Promise<WebhookEndpoint & { secret: string }> {
  return (await apiFetch<{ data: WebhookEndpoint & { secret: string } }>('/webhooks', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function updateWebhook(
  orgId: string,
  id: string,
  version: number,
  input: { url?: string; description?: string; eventTypes?: string[]; enabled?: boolean },
): Promise<WebhookEndpoint> {
  return (
    await apiFetch<{ data: WebhookEndpoint }>(`/webhooks/${id}`, orgId, {
      method: 'PATCH',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(input),
    })
  ).data;
}

export async function rotateWebhookSecret(orgId: string, id: string): Promise<WebhookEndpoint & { secret: string }> {
  return (await apiFetch<{ data: WebhookEndpoint & { secret: string } }>(`/webhooks/${id}/rotate-secret`, orgId, { method: 'POST' })).data;
}

export async function deleteWebhook(orgId: string, id: string): Promise<void> {
  await apiFetch<{ data: unknown }>(`/webhooks/${id}`, orgId, { method: 'DELETE' });
}

export async function dispatchWebhooks(orgId: string): Promise<DispatchResult> {
  return (await apiFetch<{ data: DispatchResult }>('/webhooks/dispatch', orgId, { method: 'POST' })).data;
}

export async function redeliverWebhook(orgId: string, endpointId: string, deliveryId: string): Promise<WebhookDelivery> {
  return (await apiFetch<{ data: WebhookDelivery }>(`/webhooks/${endpointId}/deliveries/${deliveryId}/redeliver`, orgId, { method: 'POST' })).data;
}

export async function pingWebhook(orgId: string, id: string): Promise<{ ok: boolean; statusCode: number | null; error: string | null; event: string }> {
  return (await apiFetch<{ data: { ok: boolean; statusCode: number | null; error: string | null; event: string } }>(`/webhooks/${id}/ping`, orgId, { method: 'POST' })).data;
}

// --- Support tickets -------------------------------------------------------
export interface Ticket {
  id: string;
  project_id: string | null;
  number: string;
  subject: string;
  body: string;
  category: string;
  priority: string;
  status: string;
  requester_id: string | null;
  assignee_id: string | null;
  resolution: string | null;
  first_response_at: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  closed_by: string | null;
  closed_at: string | null;
  version: number;
  created_at: string;
  sla: TicketSla;
}
export interface TicketSla {
  responseHours: number;
  resolutionHours: number;
  responseDueAt: string | null;
  resolutionDueAt: string | null;
  responded: boolean;
  resolved: boolean;
  responseBreached: boolean;
  resolutionBreached: boolean;
  responseRemainingMs: number | null;
  resolutionRemainingMs: number | null;
  /** Milliseconds the resolution clock has been paused (time spent waiting on the requester). */
  pausedMs: number;
}
export interface TicketComment {
  id: string;
  ticket_id: string;
  author_id: string | null;
  body: string;
  internal: boolean;
  created_at: string;
}

export async function listTickets(orgId: string, filter?: { status?: string; assignee?: string }): Promise<Ticket[]> {
  const q = new URLSearchParams();
  if (filter?.status) q.set('status', filter.status);
  if (filter?.assignee) q.set('assignee', filter.assignee);
  const qs = q.toString();
  return (await apiFetch<{ data: Ticket[] }>(`/support-tickets${qs ? `?${qs}` : ''}`, orgId)).data;
}

export async function getTicket(orgId: string, id: string): Promise<{ ticket: Ticket; comments: TicketComment[] }> {
  return (await apiFetch<{ data: { ticket: Ticket; comments: TicketComment[] } }>(`/support-tickets/${id}`, orgId)).data;
}

export async function createTicket(
  orgId: string,
  input: { subject: string; body: string; category?: string; priority?: string; projectId?: string },
): Promise<Ticket> {
  return (await apiFetch<{ data: Ticket }>('/support-tickets', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function updateTicket(
  orgId: string,
  id: string,
  version: number,
  input: { subject?: string; category?: string; priority?: string; status?: string; assigneeId?: string; resolution?: string },
): Promise<Ticket> {
  return (
    await apiFetch<{ data: Ticket }>(`/support-tickets/${id}`, orgId, {
      method: 'PATCH',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(input),
    })
  ).data;
}

export async function addTicketComment(
  orgId: string,
  id: string,
  input: { body: string; internal?: boolean },
): Promise<TicketComment> {
  return (await apiFetch<{ data: TicketComment }>(`/support-tickets/${id}/comments`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export interface SlaTargets { responseHours: number; resolutionHours: number }
export interface SlaPolicy { urgent: SlaTargets; high: SlaTargets; medium: SlaTargets; low: SlaTargets }
export interface SlaSettings { policy: SlaPolicy; defaults: SlaPolicy; escalationHours: number | null }

export async function getSlaSettings(orgId: string): Promise<SlaSettings> {
  return (await apiFetch<{ data: SlaSettings }>('/support-tickets/sla', orgId)).data;
}
export async function updateSlaSettings(
  orgId: string,
  input: Partial<{
    urgentResponseHours: number; urgentResolutionHours: number;
    highResponseHours: number; highResolutionHours: number;
    mediumResponseHours: number; mediumResolutionHours: number;
    lowResponseHours: number; lowResolutionHours: number;
    escalationHours: number;
  }>,
): Promise<SlaPolicy> {
  return (await apiFetch<{ data: SlaPolicy }>('/support-tickets/sla', orgId, { method: 'PUT', body: JSON.stringify(input) })).data;
}

export interface TicketAnalytics {
  total: number;
  open: number;
  resolved: number;
  closed: number;
  unanswered: number;
  byStatus: { status: string; count: number }[];
  byPriority: { priority: string; count: number }[];
  byCategory: { category: string; count: number }[];
  sla: { responseBreached: number; resolutionBreached: number; responseBreachRate: number | null; resolutionBreachRate: number | null };
  avgFirstResponseHours: number | null;
  avgResolutionHours: number | null;
}
export async function getTicketAnalytics(orgId: string): Promise<TicketAnalytics> {
  return (await apiFetch<{ data: TicketAnalytics }>('/support-tickets/analytics', orgId)).data;
}

export type WatchLevel = 'escalating' | 'breached' | 'due_soon';
export interface WatchlistItem {
  id: string;
  number: string;
  subject: string;
  priority: string;
  status: string;
  assigneeId: string | null;
  level: WatchLevel;
  milestone: 'response' | 'resolution';
  dueAt: string | null;
  remainingMs: number;
  overdueMs: number;
}
export interface SlaWatchlist {
  items: WatchlistItem[];
  counts: { escalating: number; breached: number; dueSoon: number };
}
export async function getTicketWatchlist(orgId: string): Promise<SlaWatchlist> {
  return (await apiFetch<{ data: SlaWatchlist }>('/support-tickets/watchlist', orgId)).data;
}

// --- Custom branding -------------------------------------------------------
export interface Branding {
  displayName: string | null;
  brandColor: string | null;
  supportEmail: string | null;
  supportUrl: string | null;
  effectiveColor: string;
  textColor: string;
}

export async function getBranding(orgId: string): Promise<Branding> {
  return (await apiFetch<{ data: Branding }>('/branding', orgId)).data;
}

export async function updateBranding(
  orgId: string,
  input: Partial<{ displayName: string; brandColor: string; supportEmail: string; supportUrl: string }>,
): Promise<Branding> {
  return (await apiFetch<{ data: Branding }>('/branding', orgId, { method: 'PUT', body: JSON.stringify(input) })).data;
}

// --- CRM leads -------------------------------------------------------------
export interface Lead {
  id: string;
  number: string;
  title: string;
  company: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  source: string;
  stage: string;
  estimated_value: string;
  currency: string;
  owner_id: string | null;
  expected_close_date: string | null;
  notes: string | null;
  lost_reason: string | null;
  converted_project_id: string | null;
  next_follow_up_at: string | null;
  version: number;
  created_at: string;
}
export interface LeadFollowUp {
  lead: Lead;
  state: 'none' | 'overdue' | 'due' | 'upcoming';
}
export interface LeadActivity {
  id: string;
  lead_id: string;
  kind: string;
  body: string;
  occurred_at: string;
  author_id: string | null;
}
export interface Pipeline {
  stages: { stage: string; count: number; value: number; weighted: number }[];
  totalValue: number;
  totalWeighted: number;
}
export interface LeadSourceStat {
  source: string;
  count: number;
  won: number;
  lost: number;
  open: number;
  value: number;
  wonValue: number;
  winRate: number | null;
}
export interface LeadAnalytics {
  total: number;
  open: number;
  won: number;
  lost: number;
  closed: number;
  winRate: number | null;
  openValue: number;
  wonValue: number;
  lostValue: number;
  avgWonValue: number | null;
  bySource: LeadSourceStat[];
  lostReasons: { reason: string; count: number }[];
}

export async function listLeads(orgId: string, filter?: { stage?: string }): Promise<Lead[]> {
  const qs = filter?.stage ? `?stage=${encodeURIComponent(filter.stage)}` : '';
  return (await apiFetch<{ data: Lead[] }>(`/leads${qs}`, orgId)).data;
}

export async function leadPipeline(orgId: string): Promise<Pipeline> {
  return (await apiFetch<{ data: Pipeline }>('/leads/pipeline', orgId)).data;
}

export async function leadAnalytics(orgId: string): Promise<LeadAnalytics> {
  return (await apiFetch<{ data: LeadAnalytics }>('/leads/analytics', orgId)).data;
}

export async function getLead(orgId: string, id: string): Promise<{ lead: Lead; activities: LeadActivity[] }> {
  return (await apiFetch<{ data: { lead: Lead; activities: LeadActivity[] } }>(`/leads/${id}`, orgId)).data;
}

export async function createLead(
  orgId: string,
  input: { title: string; company?: string; contactName?: string; contactEmail?: string; source?: string; estimatedValue?: number },
): Promise<Lead> {
  return (await apiFetch<{ data: Lead }>('/leads', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function updateLead(
  orgId: string,
  id: string,
  version: number,
  input: { stage?: string; estimatedValue?: number; notes?: string; lostReason?: string; title?: string },
): Promise<Lead> {
  return (
    await apiFetch<{ data: Lead }>(`/leads/${id}`, orgId, {
      method: 'PATCH',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(input),
    })
  ).data;
}

export async function addLeadActivity(
  orgId: string,
  id: string,
  input: { kind?: string; body: string },
): Promise<LeadActivity> {
  return (await apiFetch<{ data: LeadActivity }>(`/leads/${id}/activities`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function convertLead(
  orgId: string,
  id: string,
  version: number,
  input: { name?: string; type?: string },
): Promise<{ lead: Lead; projectId: string }> {
  return (
    await apiFetch<{ data: { lead: Lead; projectId: string } }>(`/leads/${id}/convert`, orgId, {
      method: 'POST',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(input),
    })
  ).data;
}

export async function setLeadFollowUp(orgId: string, id: string, version: number, nextFollowUpAt: string | null): Promise<Lead> {
  return (
    await apiFetch<{ data: Lead }>(`/leads/${id}/follow-up`, orgId, {
      method: 'PUT',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(nextFollowUpAt ? { nextFollowUpAt } : {}),
    })
  ).data;
}

export async function leadFollowUps(orgId: string, scope?: 'mine' | 'due'): Promise<LeadFollowUp[]> {
  const qs = scope ? `?scope=${scope}` : '';
  return (await apiFetch<{ data: LeadFollowUp[] }>(`/leads/follow-ups${qs}`, orgId)).data;
}

// --- Proposals -------------------------------------------------------------
export interface Proposal {
  id: string;
  number: string;
  lead_id: string | null;
  title: string;
  client_name: string | null;
  currency: string;
  status: string;
  tax_percent: string;
  subtotal: string;
  tax_amount: string;
  total: string;
  valid_until: string | null;
  notes: string | null;
  terms: string | null;
  decision_note: string | null;
  client_decided_name: string | null;
  converted_estimate_id: string | null;
  version: number;
  created_at: string;
}
export interface ProposalItem {
  id: string;
  proposal_id: string;
  description: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
  sort_order: number;
}
export interface ProposalItemInput {
  description: string;
  unit?: string;
  quantity: number;
  rate: number;
}

export async function listProposals(orgId: string, filter?: { status?: string }): Promise<Proposal[]> {
  const qs = filter?.status ? `?status=${encodeURIComponent(filter.status)}` : '';
  return (await apiFetch<{ data: Proposal[] }>(`/proposals${qs}`, orgId)).data;
}
export interface ProposalPipelineAnalytics {
  total: number;
  byStatus: { draft: number; sent: number; accepted: number; rejected: number; withdrawn: number };
  openValue: number;
  wonValue: number;
  winRate: number | null;
  expiredOpen: number;
}
export async function getProposalAnalytics(orgId: string): Promise<ProposalPipelineAnalytics> {
  return (await apiFetch<{ data: ProposalPipelineAnalytics }>('/proposals/analytics', orgId)).data;
}

export async function getProposal(orgId: string, id: string): Promise<{ proposal: Proposal; items: ProposalItem[]; isExpired: boolean }> {
  return (await apiFetch<{ data: { proposal: Proposal; items: ProposalItem[]; isExpired: boolean } }>(`/proposals/${id}`, orgId)).data;
}

export async function createProposal(
  orgId: string,
  input: { title: string; clientName?: string; taxPercent?: number; validUntil?: string },
): Promise<Proposal> {
  return (await apiFetch<{ data: Proposal }>('/proposals', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function replaceProposalItems(
  orgId: string,
  id: string,
  version: number,
  items: ProposalItemInput[],
): Promise<{ proposal: Proposal; items: ProposalItem[] }> {
  return (
    await apiFetch<{ data: { proposal: Proposal; items: ProposalItem[] } }>(`/proposals/${id}/items`, orgId, {
      method: 'PUT',
      headers: { 'if-match': String(version) },
      body: JSON.stringify({ items }),
    })
  ).data;
}

async function proposalAction(orgId: string, id: string, action: string, version: number, body?: object): Promise<Proposal> {
  return (
    await apiFetch<{ data: Proposal }>(`/proposals/${id}/${action}`, orgId, {
      method: 'POST',
      headers: { 'if-match': String(version) },
      body: body ? JSON.stringify(body) : undefined,
    })
  ).data;
}

export const sendProposal = (orgId: string, id: string, version: number) => proposalAction(orgId, id, 'send', version);
export const reviseProposal = (orgId: string, id: string, version: number) => proposalAction(orgId, id, 'revise', version);
export const decideProposal = (orgId: string, id: string, version: number, decision: string, note?: string) =>
  proposalAction(orgId, id, 'decide', version, { decision, note });

export async function convertProposal(
  orgId: string,
  id: string,
  version: number,
  input: { projectId: string; title?: string },
): Promise<{ proposal: Proposal; estimateId: string; number: string }> {
  return (
    await apiFetch<{ data: { proposal: Proposal; estimateId: string; number: string } }>(`/proposals/${id}/convert`, orgId, {
      method: 'POST',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(input),
    })
  ).data;
}

export async function shareProposal(orgId: string, id: string): Promise<{ token: string; expiresAt: string }> {
  return (await apiFetch<{ data: { token: string; expiresAt: string } }>(`/proposals/${id}/share`, orgId, { method: 'POST' })).data;
}

export async function revokeProposalShare(orgId: string, id: string): Promise<void> {
  await apiFetch(`/proposals/${id}/share`, orgId, { method: 'DELETE' });
}

// ── Scoped API keys ────────────────────────────────────────────────────────

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  rate_limit_per_min: number | null;
  allowed_cidrs: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  used_this_min?: number;
}

export async function listApiKeys(orgId: string): Promise<ApiKey[]> {
  return (await apiFetch<{ data: ApiKey[] }>('/api-keys', orgId)).data;
}

/** Returns the key metadata plus the raw `secret`, which is shown only once. */
export async function createApiKey(
  orgId: string,
  input: { name: string; scopes: string[]; expiresAt?: string; rateLimitPerMin?: number; allowedCidrs?: string[] },
): Promise<ApiKey & { secret: string }> {
  return (
    await apiFetch<{ data: ApiKey & { secret: string } }>('/api-keys', orgId, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).data;
}

export async function revokeApiKey(orgId: string, id: string): Promise<ApiKey> {
  return (await apiFetch<{ data: ApiKey }>(`/api-keys/${id}`, orgId, { method: 'DELETE' })).data;
}

// ── Configurable custom forms ───────────────────────────────────────────────

export type FormFieldType = 'text' | 'textarea' | 'number' | 'boolean' | 'date' | 'select' | 'multiselect';

export interface FormFieldDef {
  key: string;
  label: string;
  type: FormFieldType;
  required?: boolean;
  options?: string[];
  min?: number;
  max?: number;
}

export interface FormTemplate {
  id: string;
  code: string;
  title: string;
  description: string | null;
  fields: FormFieldDef[];
  status: 'draft' | 'published' | 'archived';
  published_at: string | null;
  version: number;
  created_at: string;
}

export interface FormSubmission {
  id: string;
  template_id: string;
  template_version: number;
  project_id: string | null;
  data: Record<string, unknown>;
  submitted_by: string | null;
  created_at: string;
}

export async function listFormTemplates(orgId: string, status?: string): Promise<FormTemplate[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return (await apiFetch<{ data: FormTemplate[] }>(`/form-templates${q}`, orgId)).data;
}

export async function createFormTemplate(
  orgId: string,
  input: { title: string; description?: string; fields?: FormFieldDef[] },
): Promise<FormTemplate> {
  return (await apiFetch<{ data: FormTemplate }>('/form-templates', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function updateFormTemplate(
  orgId: string,
  id: string,
  version: number,
  input: { title?: string; description?: string; fields?: FormFieldDef[] },
): Promise<FormTemplate> {
  return (
    await apiFetch<{ data: FormTemplate }>(`/form-templates/${id}`, orgId, {
      method: 'PATCH',
      headers: { 'if-match': String(version) },
      body: JSON.stringify(input),
    })
  ).data;
}

async function formTemplateAction(orgId: string, id: string, action: string, version: number): Promise<FormTemplate> {
  return (
    await apiFetch<{ data: FormTemplate }>(`/form-templates/${id}/${action}`, orgId, {
      method: 'POST',
      headers: { 'if-match': String(version) },
    })
  ).data;
}

export const publishFormTemplate = (orgId: string, id: string, version: number) => formTemplateAction(orgId, id, 'publish', version);
export const archiveFormTemplate = (orgId: string, id: string, version: number) => formTemplateAction(orgId, id, 'archive', version);

export async function listFormSubmissions(orgId: string, templateId: string): Promise<FormSubmission[]> {
  return (await apiFetch<{ data: FormSubmission[] }>(`/form-templates/${templateId}/submissions`, orgId)).data;
}

export async function exportFormSubmissions(orgId: string, templateId: string): Promise<{ filename: string; csv: string }> {
  return (await apiFetch<{ data: { filename: string; csv: string } }>(`/form-templates/${templateId}/submissions/export`, orgId)).data;
}

export async function submitForm(
  orgId: string,
  templateId: string,
  input: { data: Record<string, unknown>; projectId?: string },
): Promise<FormSubmission> {
  return (await apiFetch<{ data: FormSubmission }>(`/form-templates/${templateId}/submissions`, orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

// ── HR / payroll ─────────────────────────────────────────────────────────────

export interface WageRate {
  id: string;
  user_id: string;
  hourly_rate: string;
  overtime_multiplier: string;
  standard_daily_hours: string;
  currency: string;
  version: number;
}

export interface PayrollRun {
  id: string;
  code: string;
  period_start: string;
  period_end: string;
  status: 'draft' | 'approved';
  total_regular_hours: string;
  total_overtime_hours: string;
  total_leave_days: string;
  total_gross: string;
  worker_count: number;
  approved_at: string | null;
  version: number;
  created_at: string;
}

export interface PayrollLine {
  id: string;
  user_id: string;
  regular_hours: string;
  overtime_hours: string;
  days_worked: number;
  leave_days: string;
  leave_pay: string;
  hourly_rate: string;
  overtime_multiplier: string;
  gross_pay: string;
  has_rate: boolean;
}

export async function listWageRates(orgId: string): Promise<WageRate[]> {
  return (await apiFetch<{ data: WageRate[] }>('/payroll/wage-rates', orgId)).data;
}

export async function upsertWageRate(
  orgId: string,
  userId: string,
  input: { hourlyRate: number; overtimeMultiplier?: number; standardDailyHours?: number; currency?: string },
): Promise<WageRate> {
  return (await apiFetch<{ data: WageRate }>(`/payroll/wage-rates/${userId}`, orgId, { method: 'PUT', body: JSON.stringify(input) })).data;
}

export async function listPayrollRuns(orgId: string): Promise<PayrollRun[]> {
  return (await apiFetch<{ data: PayrollRun[] }>('/payroll-runs', orgId)).data;
}

export async function getPayrollRun(orgId: string, id: string): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
  return (await apiFetch<{ data: { run: PayrollRun; lines: PayrollLine[] } }>(`/payroll-runs/${id}`, orgId)).data;
}

export async function createPayrollRun(
  orgId: string,
  input: { periodStart: string; periodEnd: string },
): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
  return (await apiFetch<{ data: { run: PayrollRun; lines: PayrollLine[] } }>('/payroll-runs', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

export async function regeneratePayrollRun(orgId: string, id: string, version: number): Promise<{ run: PayrollRun; lines: PayrollLine[] }> {
  return (await apiFetch<{ data: { run: PayrollRun; lines: PayrollLine[] } }>(`/payroll-runs/${id}/regenerate`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function approvePayrollRun(orgId: string, id: string, version: number): Promise<PayrollRun> {
  return (await apiFetch<{ data: PayrollRun }>(`/payroll-runs/${id}/approve`, orgId, { method: 'POST', headers: { 'if-match': String(version) } })).data;
}

export async function exportPayrollRun(orgId: string, id: string): Promise<{ filename: string; csv: string }> {
  return (await apiFetch<{ data: { filename: string; csv: string } }>(`/payroll-runs/${id}/export`, orgId)).data;
}

// ── Time-off / leave ─────────────────────────────────────────────────────────

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  paid: boolean;
  annual_quota_days: string;
  accrual: 'annual' | 'monthly';
  carry_forward_cap: string;
  active: boolean;
  version: number;
}

export interface LeaveRequest {
  id: string;
  user_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  working_days: string;
  half_day: boolean;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  version: number;
  created_at: string;
}

export interface LeaveBalance {
  leave_type_id: string;
  code: string;
  name: string;
  quota: number;
  accrued: number;
  carried_in: number;
  used: number;
  remaining: number;
}

export async function listLeaveTypes(orgId: string): Promise<LeaveType[]> {
  return (await apiFetch<{ data: LeaveType[] }>('/leave/types', orgId)).data;
}
export async function createLeaveType(orgId: string, input: { code: string; name: string; paid?: boolean; annualQuotaDays?: number; accrual?: 'annual' | 'monthly'; carryForwardCap?: number }): Promise<LeaveType> {
  return (await apiFetch<{ data: LeaveType }>('/leave/types', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function updateLeaveType(orgId: string, id: string, input: { name?: string; paid?: boolean; annualQuotaDays?: number; accrual?: 'annual' | 'monthly'; carryForwardCap?: number; active?: boolean }): Promise<LeaveType> {
  return (await apiFetch<{ data: LeaveType }>(`/leave/types/${id}`, orgId, { method: 'PATCH', body: JSON.stringify(input) })).data;
}

export async function listLeaveRequests(orgId: string, filter?: { status?: string; userId?: string }): Promise<LeaveRequest[]> {
  const qs = new URLSearchParams();
  if (filter?.status) qs.set('status', filter.status);
  if (filter?.userId) qs.set('userId', filter.userId);
  const q = qs.toString();
  return (await apiFetch<{ data: LeaveRequest[] }>(`/leave/requests${q ? `?${q}` : ''}`, orgId)).data;
}
export async function listMyLeave(orgId: string): Promise<LeaveRequest[]> {
  return (await apiFetch<{ data: LeaveRequest[] }>('/leave/requests/mine', orgId)).data;
}
export async function createLeaveRequest(orgId: string, input: { leaveTypeId: string; startDate: string; endDate: string; halfDay?: boolean; reason?: string }): Promise<LeaveRequest> {
  return (await apiFetch<{ data: LeaveRequest }>('/leave/requests', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}

async function leaveAction(orgId: string, id: string, action: string, version: number, body?: object): Promise<LeaveRequest> {
  return (await apiFetch<{ data: LeaveRequest }>(`/leave/requests/${id}/${action}`, orgId, {
    method: 'POST',
    headers: { 'if-match': String(version) },
    body: body ? JSON.stringify(body) : undefined,
  })).data;
}
export const approveLeaveRequest = (orgId: string, id: string, version: number) => leaveAction(orgId, id, 'approve', version);
export const rejectLeaveRequest = (orgId: string, id: string, version: number, note: string) => leaveAction(orgId, id, 'reject', version, { note });
export const cancelLeaveRequest = (orgId: string, id: string, version: number) => leaveAction(orgId, id, 'cancel', version);

export async function myLeaveBalance(orgId: string): Promise<LeaveBalance[]> {
  return (await apiFetch<{ data: LeaveBalance[] }>('/leave/balance/mine', orgId)).data;
}

export interface Holiday {
  id: string;
  holiday_date: string;
  name: string;
  version: number;
}
export async function listHolidays(orgId: string, year?: number): Promise<Holiday[]> {
  const q = year ? `?year=${year}` : '';
  return (await apiFetch<{ data: Holiday[] }>(`/leave/holidays${q}`, orgId)).data;
}
export async function createHoliday(orgId: string, input: { date: string; name: string }): Promise<Holiday> {
  return (await apiFetch<{ data: Holiday }>('/leave/holidays', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function deleteHoliday(orgId: string, id: string): Promise<{ id: string }> {
  return (await apiFetch<{ data: { id: string } }>(`/leave/holidays/${id}`, orgId, { method: 'DELETE' })).data;
}

// --- Commercial SaaS subscriptions (phase 8) -------------------------------
export interface Plan {
  code: string;
  name: string;
  maxSeats: number | null;
  maxProjects: number | null;
  storageGb: number | null;
  features: string[];
  monthlyPriceCents: number | null;
  isActive: boolean;
  sortOrder: number;
}
export interface Entitlements {
  status: string;
  active: boolean;
  features: string[];
  limits: { seats: number | null; projects: number | null; storageGb: number | null };
  usage: { seats: number; projects: number };
  remaining: { seats: number | null; projects: number | null };
  atLimit: { seats: boolean; projects: boolean };
}
export interface SubscriptionView {
  subscription: {
    id: string;
    planCode: string;
    status: string;
    seats: number;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    suspensionReason: string | null;
  };
  plan: Plan;
  entitlements: Entitlements;
  storage?: { usedBytes: number; limitBytes: number | null };
}
export interface SubscriptionEvent {
  event: string;
  from_status: string | null;
  to_status: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export async function getSubscription(orgId: string): Promise<SubscriptionView> {
  return (await apiFetch<{ data: SubscriptionView }>('/subscription', orgId)).data;
}
export async function listPlans(orgId: string): Promise<Plan[]> {
  return (await apiFetch<{ data: Plan[] }>('/subscription/plans', orgId)).data;
}
export async function listSubscriptionEvents(orgId: string): Promise<SubscriptionEvent[]> {
  return (await apiFetch<{ data: SubscriptionEvent[] }>('/subscription/events', orgId)).data;
}
export async function changePlan(orgId: string, planCode: string): Promise<SubscriptionView> {
  return (await apiFetch<{ data: SubscriptionView }>('/subscription/plan', orgId, { method: 'POST', body: JSON.stringify({ planCode }) })).data;
}
export async function setSubscriptionSeats(orgId: string, seats: number): Promise<SubscriptionView> {
  return (await apiFetch<{ data: SubscriptionView }>('/subscription/seats', orgId, { method: 'POST', body: JSON.stringify({ seats }) })).data;
}
export async function suspendSubscription(orgId: string, reason?: string): Promise<SubscriptionView> {
  return (await apiFetch<{ data: SubscriptionView }>('/subscription/suspend', orgId, { method: 'POST', body: JSON.stringify({ reason }) })).data;
}
export async function resumeSubscription(orgId: string): Promise<SubscriptionView> {
  return (await apiFetch<{ data: SubscriptionView }>('/subscription/resume', orgId, { method: 'POST', body: '{}' })).data;
}
export async function cancelSubscription(orgId: string): Promise<SubscriptionView> {
  return (await apiFetch<{ data: SubscriptionView }>('/subscription/cancel', orgId, { method: 'POST', body: '{}' })).data;
}

// --- Subscription invoices & renewal (phase 8) -----------------------------
// Named with a `Subscription` prefix to avoid clashing with the AP vendor
// `Invoice` / `listInvoices` from the billing module above.
export interface SubscriptionInvoice {
  id: string;
  number: string;
  planCode: string;
  seats: number;
  periodStart: string;
  periodEnd: string;
  amountCents: number;
  currency: string;
  status: 'open' | 'paid' | 'void';
  issuedAt: string;
  dueAt: string | null;
  paidAt: string | null;
}
export interface RenewalResult {
  subscription: SubscriptionView;
  invoice: SubscriptionInvoice | null;
}

export async function renewSubscription(orgId: string): Promise<RenewalResult> {
  return (await apiFetch<{ data: RenewalResult }>('/subscription/renew', orgId, { method: 'POST', body: '{}' })).data;
}
export async function listSubscriptionInvoices(orgId: string): Promise<SubscriptionInvoice[]> {
  return (await apiFetch<{ data: SubscriptionInvoice[] }>('/subscription/invoices', orgId)).data;
}
export async function paySubscriptionInvoice(orgId: string, id: string): Promise<SubscriptionInvoice> {
  return (await apiFetch<{ data: SubscriptionInvoice }>(`/subscription/invoices/${id}/pay`, orgId, { method: 'POST', body: '{}' })).data;
}
export async function voidSubscriptionInvoice(orgId: string, id: string): Promise<SubscriptionInvoice> {
  return (await apiFetch<{ data: SubscriptionInvoice }>(`/subscription/invoices/${id}/void`, orgId, { method: 'POST', body: '{}' })).data;
}

// --- Invoice payment via the payment provider (phase 8) --------------------
export interface CheckoutResult {
  intentId: string;
  invoiceId: string;
  provider: string;
  providerRef: string;
  clientSecret: string;
  amountCents: number;
  currency: string;
  status: string;
}
/** Open a payment intent for an invoice; the client secret completes the charge at the provider. */
export async function checkoutInvoice(orgId: string, id: string): Promise<CheckoutResult> {
  return (await apiFetch<{ data: CheckoutResult }>(`/subscription/invoices/${id}/checkout`, orgId, { method: 'POST', body: '{}' })).data;
}

// --- Account offboarding (phase 8) -----------------------------------------
export interface ClosureStatus {
  status: 'active' | 'pending' | 'canceled' | 'purged';
  requestedAt?: string;
  scheduledPurgeAt?: string;
  reason?: string | null;
}
export async function exportAccount(orgId: string): Promise<Record<string, unknown>> {
  return (await apiFetch<{ data: Record<string, unknown> }>('/account/export', orgId)).data;
}
export async function getAccountClosure(orgId: string): Promise<ClosureStatus> {
  return (await apiFetch<{ data: ClosureStatus }>('/account/closure', orgId)).data;
}
export async function closeAccount(orgId: string, reason?: string): Promise<ClosureStatus> {
  return (await apiFetch<{ data: ClosureStatus }>('/account/close', orgId, { method: 'POST', body: JSON.stringify({ reason }) })).data;
}
export async function reopenAccount(orgId: string): Promise<ClosureStatus> {
  return (await apiFetch<{ data: ClosureStatus }>('/account/reopen', orgId, { method: 'POST', body: '{}' })).data;
}
export interface PurgeResult {
  orgId: string;
  purged: boolean;
  orgName: string | null;
  rowCounts: Record<string, number>;
}
/** Irreversibly purge this org once its closure grace period has lapsed. */
export async function purgeAccount(orgId: string): Promise<PurgeResult> {
  return (await apiFetch<{ data: PurgeResult }>('/account/purge', orgId, { method: 'POST', body: '{}' })).data;
}

// --- Custom role administration (roles module) ---------------------------
export interface RoleDetail {
  id: string;
  key: string;
  name: string;
  is_system: boolean;
  permissions: string[];
  member_count: number;
}
export interface PermissionCatalogEntry {
  key: string;
  description: string | null;
  group: string;
}
export interface RolePresetInfo {
  key: string;
  name: string;
  description: string;
  permissions: string[];
  already_exists: boolean;
}

export async function listRoles(orgId: string): Promise<RoleDetail[]> {
  return (await apiFetch<{ data: RoleDetail[] }>('/roles', orgId)).data;
}
export async function listPermissionCatalog(orgId: string): Promise<PermissionCatalogEntry[]> {
  return (await apiFetch<{ data: PermissionCatalogEntry[] }>('/roles/catalog', orgId)).data;
}
export async function listRolePresets(orgId: string): Promise<RolePresetInfo[]> {
  return (await apiFetch<{ data: RolePresetInfo[] }>('/roles/presets', orgId)).data;
}
export async function createRole(orgId: string, input: { name: string; permissionKeys: string[] }): Promise<RoleDetail> {
  return (await apiFetch<{ data: RoleDetail }>('/roles', orgId, { method: 'POST', body: JSON.stringify(input) })).data;
}
export async function applyRolePreset(orgId: string, presetKey: string): Promise<RoleDetail> {
  return (await apiFetch<{ data: RoleDetail }>(`/roles/presets/${presetKey}`, orgId, { method: 'POST', body: '{}' })).data;
}
export async function updateRole(orgId: string, id: string, input: { name?: string; permissionKeys?: string[] }): Promise<RoleDetail> {
  return (await apiFetch<{ data: RoleDetail }>(`/roles/${id}`, orgId, { method: 'PATCH', body: JSON.stringify(input) })).data;
}
export async function deleteRole(orgId: string, id: string): Promise<void> {
  await apiFetch(`/roles/${id}`, orgId, { method: 'DELETE' });
}

export interface StarterSetResult {
  created: RoleDetail[];
  skipped: { key: string; name: string }[];
}
/** One-click: create the full recommended architecture-firm role set (idempotent). */
export async function applyRoleStarterSet(orgId: string): Promise<StarterSetResult> {
  return (await apiFetch<{ data: StarterSetResult }>('/roles/starter-set', orgId, { method: 'POST', body: '{}' })).data;
}

// --- Studio tools ----------------------------------------------------------
const body = (method: string, value: unknown, version?: number): RequestInit => ({
  method, body: JSON.stringify(value), headers: version === undefined ? undefined : { 'if-match': String(version) },
});
async function data<T>(path: string, orgId: string, init?: RequestInit): Promise<T> {
  return (await apiFetch<{ data: T }>(path, orgId, init)).data;
}
const of = (projectId: string) => `?projectId=${encodeURIComponent(projectId)}`;

export type ProjectPhase = 'design' | 'approvals' | 'construction' | 'finishing' | 'handover';
export type ProjectHealth = 'on_track' | 'at_risk' | 'delayed' | 'on_hold';
export interface ProjectSummary {
  project: { id: string; name: string; type: string; status: string; address: string | null; start_date: string | null };
  progress: { percent: number; phase: ProjectPhase; status: ProjectHealth; note: string | null; created_at: string; by_name: string | null } | null;
  planPercent: number | null;
  money: { value: number; received: number } | null;
  activity: { kind: 'progress' | 'report' | 'drawing' | 'permit' | 'issue'; at: string; detail: string; by_name: string | null }[];
}
export const getProjectSummary = (orgId: string, id: string) => data<ProjectSummary>(`/projects/${id}/summary`, orgId);
export const updateProgress = (orgId: string, id: string, v: { percent: number; phase: ProjectPhase; status: ProjectHealth; note?: string }) =>
  data<ProjectSummary>(`/projects/${id}/progress`, orgId, body('POST', v));

export type Direction = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export interface VastuFrame { x: number; y: number; w: number; h: number }
export interface VastuRoom { kind: string; x: number; y: number; label?: string }
export interface VastuQuestion { text: string; answer?: string; decision: 'open' | 'keep' | 'change' }
export interface VastuFinding { zone: Direction | 'C'; verdict: 'good' | 'ok' | 'avoid'; text: string }
export interface VastuRule { key: string; label: string; best: (Direction | 'C')[]; ok: (Direction | 'C')[]; why: string }
export interface VastuInput { name: string; drawingId: string | null; topDirection: Direction | null; frame: VastuFrame; rooms: VastuRoom[]; questions: VastuQuestion[] }
export interface VastuReview {
  id: string; drawing_id: string | null; name: string; top_direction: Direction | null; frame: VastuFrame; rooms: VastuRoom[];
  questions: VastuQuestion[]; version: number; findings: VastuFinding[] | null;
}
interface VastuSaved { id: string; reviews: VastuReview[] }
export const getVastuGuide = (orgId: string) => data<VastuRule[]>('/vastu/guide', orgId);
export const checkVastu = (orgId: string, v: Pick<VastuInput, 'topDirection' | 'frame' | 'rooms'>) => data<VastuFinding[] | null>('/vastu/check', orgId, body('POST', v));
export const listVastu = (orgId: string, projectId: string) => data<VastuReview[]>(`/vastu/reviews${of(projectId)}`, orgId);
export const saveVastu = (orgId: string, projectId: string, v: VastuInput, was?: { id: string; version: number }) => was
  ? data<VastuSaved>(`/vastu/reviews/${was.id}`, orgId, body('PUT', v, was.version))
  : data<VastuSaved>('/vastu/reviews', orgId, body('POST', { ...v, projectId }));
export const deleteVastu = (orgId: string, id: string) => data<VastuReview[]>(`/vastu/reviews/${id}`, orgId, { method: 'DELETE' });

export interface QuoteCheckLine { description: string; unit: string; quantity: number; rate: number; amount?: number | null }
export interface QuoteCheckInput {
  title: string; vendorName: string; lines: QuoteCheckLine[]; taxPct: number | null; statedTotal: number | null; decision: 'open' | 'accepted' | 'rejected'; note: string | null;
}
export interface QuoteCheck {
  id: string; title: string; vendor_name: string; lines: QuoteCheckLine[]; tax_pct: number | null; stated_total: number | null;
  decision: 'open' | 'accepted' | 'rejected'; note: string | null; version: number; created_at: string;
  result: {
    findings: { kind: string; line: number | null; text: string; amount: number | null }[];
    subtotal: number; tax: number; total: number; compared: number; saving: number;
  };
}
interface QuoteSaved { id: string; checks: QuoteCheck[] }
export const listQuoteChecks = (orgId: string, projectId: string) => data<QuoteCheck[]>(`/quote-checks${of(projectId)}`, orgId);
export const saveQuoteCheck = (orgId: string, projectId: string, v: QuoteCheckInput, was?: { id: string; version: number }) => was
  ? data<QuoteSaved>(`/quote-checks/${was.id}`, orgId, body('PUT', v, was.version))
  : data<QuoteSaved>('/quote-checks', orgId, body('POST', { ...v, projectId }));
export const deleteQuoteCheck = (orgId: string, id: string) => data<QuoteCheck[]>(`/quote-checks/${id}`, orgId, { method: 'DELETE' });

export interface VendorScore {
  id: string; name: string; phone: string | null; contact_email: string | null; orders: number; ordered_value: number;
  received_pct: number | null; first_delivery_days: number | null; invited: number; quoted: number; won: number; above_lowest_pct: number | null; compared: number;
  ratings: number; rating: number | null; quality: number | null; timing: number | null; price: number | null; service: number | null;
}
export interface VendorMarks { quality: number; timing: number; price: number; service: number; note?: string }
export interface VendorRating extends Required<VendorMarks> { id: string; created_at: string; by_name: string | null; mine: boolean }
export const listVendorScores = (orgId: string) => data<VendorScore[]>('/vendor-scores', orgId);
export const listVendorRatings = (orgId: string, vendorId: string) => data<VendorRating[]>(`/vendor-scores/${vendorId}/ratings`, orgId);
export const rateVendor = (orgId: string, vendorId: string, v: VendorMarks) => data<VendorScore[]>(`/vendor-scores/${vendorId}/ratings`, orgId, body('POST', v));
export const deleteVendorRating = (orgId: string, id: string) => data<VendorScore[]>(`/vendor-scores/ratings/${id}`, orgId, { method: 'DELETE' });

export interface InvestmentEntry { id: string; kind: 'paid_in' | 'paid_out'; amount: number; on_date: string; note: string | null }
export interface Investment {
  id: string; project_id: string; project_name: string; committed: number; share_pct: number | null; version: number; paid_in: number; paid_out: number; entries: InvestmentEntry[];
}
export interface Investor { id: string; name: string; phone: string | null; email: string | null; note: string | null; version: number; investments: Investment[] }
export const listInvestors = (orgId: string) => data<Investor[]>('/investors', orgId);
export const saveInvestor = (orgId: string, v: { name: string; phone: string; email: string; note: string }, was?: { id: string; version: number }) =>
  data<Investor[]>(was ? `/investors/${was.id}` : '/investors', orgId, body(was ? 'PUT' : 'POST', v, was?.version));
export const deleteInvestor = (orgId: string, id: string) => data<Investor[]>(`/investors/${id}`, orgId, { method: 'DELETE' });
export const addInvestment = (orgId: string, investorId: string, v: { projectId: string; committed: number; sharePct: number | null }) =>
  data<Investor[]>(`/investors/${investorId}/investments`, orgId, body('POST', v));
export const saveInvestment = (orgId: string, was: { id: string; version: number }, v: { committed: number; sharePct: number | null }) =>
  data<Investor[]>(`/investors/investments/${was.id}`, orgId, body('PUT', v, was.version));
export const deleteInvestment = (orgId: string, id: string) => data<Investor[]>(`/investors/investments/${id}`, orgId, { method: 'DELETE' });
export const addInvestmentEntry = (orgId: string, investmentId: string, v: { kind: 'paid_in' | 'paid_out'; amount: number; onDate: string; note: string }) =>
  data<Investor[]>(`/investors/investments/${investmentId}/entries`, orgId, body('POST', v));
export const deleteInvestmentEntry = (orgId: string, id: string) => data<Investor[]>(`/investors/entries/${id}`, orgId, { method: 'DELETE' });

export type PropertyStage = 'new' | 'visited' | 'papers' | 'negotiating' | 'bought' | 'dropped';
export type PropertyKind = 'plot' | 'house' | 'flat' | 'building' | 'shop' | 'farm_land';
export interface PropertyInput {
  title: string; kind: PropertyKind; stage: PropertyStage; district: string; village: string; surveyNo: string | null; askingPrice: number | null; extentSqm: number | null;
  lat: number | null; lng: number | null; contactName: string | null; contactPhone: string | null; link: string | null; nextStep: string | null; nextOn: string | null;
  papers?: { name: string; done: boolean }[]; note: string | null;
}
export interface PropertyLead {
  id: string; title: string; kind: PropertyKind; stage: PropertyStage; district: string; village: string; survey_no: string | null; asking_price: number | null; extent_sqm: number | null;
  lat: number | null; lng: number | null; contact_name: string | null; contact_phone: string | null; link: string | null; next_step: string | null; next_on: string | null;
  papers: { name: string; done: boolean }[]; note: string | null; version: number;
  guideline_per_sqm: number | null; guideline_from: string | null; others_per_sqm: number | null; others: number;
}
interface PropertySaved { id: string; properties: PropertyLead[] }
export const listProperties = (orgId: string) => data<PropertyLead[]>('/properties', orgId);
export const saveProperty = (orgId: string, v: PropertyInput, was?: { id: string; version: number }) =>
  data<PropertySaved>(was ? `/properties/${was.id}` : '/properties', orgId, body(was ? 'PUT' : 'POST', v, was?.version));
export const deleteProperty = (orgId: string, id: string) => data<PropertyLead[]>(`/properties/${id}`, orgId, { method: 'DELETE' });
