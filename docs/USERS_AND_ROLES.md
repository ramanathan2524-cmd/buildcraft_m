# BuildCraft users and roles

**One mobile sign-in, four built-in firm roles.** People sign in with their email and password through Supabase. Their membership in a firm determines what they can do there. Nobody needs a separate app for the site, the studio or the client.

[Sign-in screen](mobile/login.png) · [Site Engineer home](mobile/home.png) · [Tool search](mobile/tools.png)

These Flutter previews use sample project data. The login preview shows an unconfigured build.

## Choose a role

| Role | Good fit | Typical work | Important limits |
| --- | --- | --- | --- |
| Organization Owner | Principal, director or trusted firm administrator | Create projects, invite members, assign roles, manage firm settings, subscriptions and integrations | Holds all standard firm permissions. Some actions still require project membership or an independent approver. Reserve this role for people who can administer the whole firm. |
| Site Engineer | Trusted project architect, project manager or site lead | Coordinate drawings and revisions, raise requests for information (RFIs), manage inspections, meetings, schedules, reports and handovers | Includes access to finance, proposals and leave approvals. Cannot administer members, create projects, answer RFIs or sign off inspections by default. |
| Worker | Site operative, technician or field assistant | Check in, view assigned tasks, comment, read drawings, raise issues and RFIs, report safety incidents, request leave and use chat | Cannot advance task status, edit drawings, see the firm-wide project list or open finance by default. |
| Client | Building owner or client representative reviewing delivery | Review assigned project reports, inspections, RFIs and assets. Submit forms and accept or reject issued handovers | No internal chat, finance, staff tasks or drawing register by default. A project assignment is essential. |

These are the defaults in a freshly seeded database. A permission may be available through the API or administration dashboard even when the mobile screen offers only part of a workflow.

## What each role can do

| Workflow | Owner | Site Engineer | Worker | Client |
| --- | --- | --- | --- | --- |
| Create projects and invite staff | Yes | No | No | No |
| Attendance and own leave requests | Yes | Yes | Yes | No |
| Tasks | Manage | Read, update, comment | Read and comment | No |
| Drawing register | Manage | Read and create | Read | No |
| RFIs | Raise, update and answer | Raise and update | Raise and read | Read |
| Inspections | Manage and approve | Create and update | No | Read |
| Daily reports | Generate and read | Generate and read | No | Read |
| Forms | Manage and submit | Manage and submit | Read and submit | Published forms within scope |
| Handover | Manage and decide | Manage | No | Review and decide |
| Budgets and expenses | Manage | Read budgets, record expenses | No | No |
| Support tickets | Manage | Manage | Raise and comment | No |

## Set up an architecture project

1. **Principal** — Sign in with a provisioned Supabase account. If you have no firm yet, choose **Start a new firm**. Only the person setting up the practice should create it. Staff should join the existing firm.
2. **Owner** — Choose **Account → New project**, enter a name and select **Architectural** or **Interior**. The creator joins that project automatically.
3. **Owner** — Open **Account → Invite to project**. Check the project and recipient email. Choose Worker, Site Engineer or Client. Creating the invitation displays a one-time token. Share it privately with the intended person. The mobile app does not send an email or create their Supabase account.
4. **Invitee** — Sign in with the invited address and enter the token on the join screen. The mobile join screen appears for users without an active firm. For staff already in the firm, use project membership management to add assignments.
5. **Project architect** — Use **Tools** to find Drawings, RFIs, Meetings and Submittals. For example, review a revised drawing in the project register and coordinate an open question with the person allowed to answer it. CAD and BIM authoring stay in the design software.
6. **Client** — Check that only the intended projects appear. Review daily reports and inspections before deciding on an issued handover. If a project is missing, ask the owner to verify the assignment.

**For a design-only consultant**, review permissions before choosing Site Engineer. If costs and personnel decisions must stay private, configure a narrower firm role with only the required permissions, or share only the specific deliverable. Architect, Accountant and Vendor are not additional built-in mobile roles.

## How access works

- **Firm membership** must be active. An administrator can suspend, reactivate or revoke membership. The service protects the last active owner and prevents changing your own role.
- **Permissions** come from assigned roles and active individual grants. The Account tab shows the primary role. Home and Tools use the permissions returned by the API. Pull down to refresh after an administrator changes access.
- **Project assignment** controls what appears in the mobile project picker. That picker alone does not restrict all firm-wide records. Client memberships also use database project restrictions. An assignment never grants a missing action permission.
- **Existing installations** should apply [migration 0081](../supabase/migrations/0081_scope_existing_clients.sql) before rollout. It restricts existing primary Client memberships to assigned projects. Review assignments first. A client with no assignments can lose visibility of previously visible records. Changing someone to Client also restricts access. Switching away from Client preserves existing restrictions, so review project access separately.
- **Shared phones** — Sync pending offline work before upgrading. This version separates queues by account and firm. It leaves earlier unlabelled entries in secure storage and does not send them under an unverified identity.
- **Offboarding** — Remove obsolete project assignments, revoke individual grants and shared links, and suspend or revoke the firm membership. Review integration keys independently.

## Other ways to participate

| Participant | Access |
| --- | --- |
| Prospective client | A shared proposal link allows review and an accept or reject decision on that offer. |
| Handover recipient | A shared handover link covers the issued package. |
| Supplier | A purchase order link supports acknowledgement. A vendor portal link shows that supplier’s issued or received orders. |
| Asset visitor | An asset QR link displays a limited asset summary. |
| Integration or platform operator | Scoped API keys and platform administration credentials belong to server-side tools. They are separate from staff logins. |

A shared link can be used by anyone who holds it. Send it only to its intended recipient and revoke it when the work ends.

## Verify before inviting a real client

Use two test projects and an account assigned to just one. Confirm the client can see that project, cannot see the second one, and cannot open finance. Repeat after a role change. Check the [seed permissions](../supabase/seed.sql), [effective permission logic](../apps/api/src/modules/auth/permissions.service.ts) and [invitation tests](../apps/api/test/e2e/onboarding.e2e.ts) if your installation differs.
