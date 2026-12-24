-- ============================================================================
-- BuildCraft seed — SYNTHETIC data for local dev & isolation tests only.
-- Two fully isolated organizations (Acme, Globex). Neither must ever be able to
-- read the other's rows through the restricted runtime role (see tests/).
-- Runs as the postgres superuser via `supabase db reset` (bypasses RLS to load).
-- DO NOT enable this data in production.
-- ============================================================================

-- --- Permission registry (resource:action) -------------------------------
insert into permissions (key, description) values
  ('org:administer','Manage organization settings'),
  ('membership:administer','Manage members & roles'),
  ('project:create','Create projects'),
  ('project:read','Read projects'),
  ('project:update','Update projects'),
  ('project:members','Enrol / remove project members (incl. client access)'),
  ('task:create','Create tasks'),
  ('task:read','Read tasks'),
  ('task:update','Update tasks'),
  ('task:assign','Assign tasks'),
  ('attendance:create','Record own attendance'),
  ('attendance:administer','Manage attendance'),
  ('media:create','Upload site media'),
  ('media:read','View site media'),
  ('issue:create','Raise issues/snags'),
  ('issue:read','View issues/snags'),
  ('issue:update','Update/assign/resolve issues'),
  ('issue:verify','Verify issue resolution'),
  ('safety:create','Report safety incidents'),
  ('safety:read','View safety incidents'),
  ('safety:manage','Investigate/close safety incidents; manage emergency contacts'),
  ('inspection:create','Create inspections / reinspections'),
  ('inspection:read','View inspections and templates'),
  ('inspection:update','Respond to and submit inspections'),
  ('inspection:approve','Approve/sign off inspections; manage templates'),
  ('report:read','View daily reports'),
  ('report:create','Prepare/consolidate daily reports'),
  ('report:submit','Review and submit daily reports'),
  ('workflow:manage','Configure approval workflows'),
  ('approval:create','Open approval requests'),
  ('approval:read','View approval requests and inbox'),
  ('chat:read','Read chat channels and messages'),
  ('chat:send','Post chat messages'),
  ('chat:manage','Create chat channels and add members'),
  ('drawing:create','Register drawings and add revisions'),
  ('drawing:read','View drawings and revisions'),
  ('drawing:approve','Approve drawing revisions'),
  ('rfi:create','Raise RFIs'),
  ('rfi:read','View RFIs'),
  ('rfi:answer','Answer RFIs'),
  ('rfi:update','Close/reopen/assign RFIs'),
  ('vendor:read','View vendors'),
  ('vendor:manage','Create/manage vendors'),
  ('mr:create','Create material requests'),
  ('mr:read','View material requests'),
  ('mr:approve','Approve/reject material requests'),
  ('po:create','Create/issue purchase orders'),
  ('po:read','View purchase orders and goods receipts'),
  ('grn:create','Record goods receipts'),
  ('inventory:read','View inventory and stock ledger'),
  ('inventory:consume','Record material consumption'),
  ('finance:read','View budgets, cost codes, expenses'),
  ('finance:manage','Manage cost codes, budgets, reversals'),
  ('expense:read','View expenses'),
  ('expense:create','Create/submit expenses'),
  ('expense:approve','Approve/reject expenses'),
  ('invoice:read','Read vendor invoices'),
  ('invoice:create','Create/submit vendor invoices'),
  ('invoice:approve','Approve/reject vendor invoices'),
  ('invoice:reconcile','Reconcile vendor invoices (three-way match)'),
  ('payment:read','Read payments'),
  ('payment:create','Record/submit payments'),
  ('payment:approve','Approve payments'),
  ('contract:read','View contracts and change orders'),
  ('contract:create','Create contracts and raise change orders'),
  ('contract:approve','Activate/close contracts; approve change orders'),
  ('rabill:read','View RA (running-account) bills'),
  ('rabill:create','Prepare/submit RA bills'),
  ('rabill:certify','Certify/reject RA bills'),
  ('receipt:read','View client receipts'),
  ('receipt:create','Record/submit client receipts'),
  ('receipt:approve','Approve client receipts'),
  ('contractorbill:read','View contractor (subcontractor) bills'),
  ('contractorbill:create','Prepare/submit contractor bills'),
  ('contractorbill:certify','Certify/reject contractor bills'),
  ('estimate:read','View estimates / BOQ'),
  ('estimate:create','Prepare/submit estimates'),
  ('estimate:approve','Approve/reject estimates'),
  ('schedule:read','View the project schedule / Gantt'),
  ('schedule:write','Edit schedule activities, dependencies & resources'),
  ('schedule:baseline','Capture a schedule baseline'),
  ('submittal:read','View submittals'),
  ('submittal:create','Prepare/submit submittals & resubmittals'),
  ('submittal:review','Review submittals (return a disposition)'),
  ('ncr:read','View non-conformance reports'),
  ('ncr:create','Raise NCRs'),
  ('ncr:update','Update/assign/disposition/resolve NCRs'),
  ('ncr:verify','Verify & close NCRs'),
  ('transmittal:read','View transmittals'),
  ('transmittal:create','Create/issue transmittals'),
  ('transmittal:acknowledge','Acknowledge receipt of transmittals'),
  ('equipment:read','View the equipment / plant register'),
  ('equipment:manage','Register, edit & retire equipment'),
  ('equipment:assign','Assign/release equipment & move to/from maintenance'),
  ('equipment:log','Record equipment usage/maintenance/breakdown logs'),
  ('rfq:read','View RFQs, quotations & the comparison'),
  ('rfq:manage','Create RFQs, invite vendors, send & award'),
  ('rfq:quote','Record / withdraw vendor quotations'),
  ('audit:read','Read audit log'),
  ('asset:read','View the asset / warranty register'),
  ('asset:manage','Register, edit & decommission assets'),
  ('asset:defect','Raise & progress asset defects (acknowledge/resolve)'),
  ('asset:verify','Close (verify) asset defects — maker-checker'),
  ('maintenance:read','View PPM schedules & work orders'),
  ('maintenance:plan','Create/edit PPM schedules, generate & raise work orders'),
  ('maintenance:perform','Complete maintenance work orders'),
  ('maintenance:verify','Verify (sign off) completed work orders — maker-checker'),
  ('handover:read','View handover packages'),
  ('handover:manage','Assemble, edit & issue handover packages'),
  ('handover:accept','Accept / reject an issued handover package — client sign-off'),
  ('portfolio:read','View the cross-project portfolio dashboard'),
  ('portfolio:alerts','Run the portfolio alerts sweep (warranty/DLP expiry & overdue PPM)'),
  ('jobs:manage','Configure scheduled jobs (PPM run, alerts sweep)'),
  ('jobs:run','Run due scheduled jobs (tick) — service/scheduler caller'),
  ('meeting:read','View meeting minutes & action items'),
  ('meeting:manage','Record, edit, issue minutes & track action items'),
  ('webhook:manage','Register, edit & rotate outbound webhook endpoints'),
  ('webhook:deliver','Run the webhook dispatch cycle (fan-out + delivery) — service/scheduler caller'),
  ('ticket:read','View support tickets'),
  ('ticket:create','Raise a support ticket'),
  ('ticket:comment','Comment on a support ticket'),
  ('ticket:manage','Triage, assign, resolve & close support tickets; post internal notes'),
  ('ticket:escalation','Receive escalation alerts for support tickets overdue past the SLA grace period'),
  ('lead:read','View CRM leads & the sales pipeline'),
  ('lead:manage','Create, edit, progress, log activity on & convert CRM leads'),
  ('proposal:read','View proposals / quotations'),
  ('proposal:manage','Create, edit, send, revise & decide proposals'),
  ('apikey:read','View scoped API keys (metadata only — never the secret)'),
  ('apikey:manage','Mint & revoke scoped API keys for server-to-server access'),
  ('form:read','View custom form templates & submissions'),
  ('form:submit','Fill in & submit a published custom form'),
  ('form:manage','Author, publish & archive custom form templates'),
  ('payroll:read','View wage rates & payroll runs (confidential)'),
  ('payroll:manage','Set wage rates & generate payroll runs from attendance'),
  ('payroll:approve','Approve (freeze) a payroll run for export'),
  ('retention:run','Prune expired operational data (usage counters, delivery & job logs)'),
  ('leave:request','Request time off, view & cancel own leave requests'),
  ('leave:read','View all leave requests & balances in the organization'),
  ('leave:approve','Approve / reject leave requests & manage leave types'),
  ('branding:read','View the organization''s custom branding'),
  ('branding:manage','Set the organization''s custom branding (name, colour, support contacts)'),
  ('subscription:read','View the organization''s plan, subscription & entitlement usage'),
  ('subscription:manage','Change plan, adjust seats, suspend/resume & cancel the subscription'),
  ('land:read','View the land map, plots, guideline values & building-rule checks'),
  ('land:owner','See plot owner names (personal data)'),
  ('land:manage','Add, edit, import & verify plots and guideline values'),
  ('investor:read','View investors, their shares & payments (confidential)'),
  ('investor:manage','Add & edit investors, shares & payments'),
  ('ai:use','Use AI features')
on conflict (key) do nothing;

-- --- System roles (org_id NULL) ------------------------------------------
insert into roles (id, org_id, key, name, is_system) values
  ('00000000-0000-0000-0000-0000000000a1', null, 'OrganizationOwner','Organization Owner', true),
  ('00000000-0000-0000-0000-0000000000a2', null, 'SiteEngineer','Site Engineer', true),
  ('00000000-0000-0000-0000-0000000000a3', null, 'Worker','Worker', true),
  ('00000000-0000-0000-0000-0000000000a4', null, 'Client','Client', true)
on conflict (org_id, key) do nothing;

-- Owner gets everything; Site Engineer gets site ops; Worker minimal; Client read.
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a1', id from permissions;
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a2', id from permissions
  where key in ('project:read','task:read','task:update','attendance:create',
                'media:create','media:read','safety:create','safety:read',
                'issue:create','issue:read','issue:update',
                'inspection:create','inspection:read','inspection:update',
                'report:read','report:create','approval:create','approval:read',
                'chat:read','chat:send','chat:manage',
                'drawing:create','drawing:read',
                'rfi:create','rfi:read','rfi:update',
                'vendor:read','mr:create','mr:read',
                'po:read','grn:create','inventory:read','inventory:consume',
                'finance:read','expense:read','expense:create',
                'invoice:read','invoice:create','payment:read','payment:create',
                'contract:read','contract:create',
                'rabill:read','rabill:create',
                'receipt:read','receipt:create',
                'contractorbill:read','contractorbill:create',
                'estimate:read','estimate:create',
                'schedule:read','schedule:write',
                'submittal:read','submittal:create',
                'ncr:read','ncr:create','ncr:update',
                'transmittal:read','transmittal:create',
                'equipment:read','equipment:assign','equipment:log',
                'rfq:read','rfq:quote',
                'asset:read','asset:defect',
                'maintenance:read','maintenance:perform',
                'handover:read','handover:manage',
                'meeting:read','meeting:manage',
                'portfolio:read',
                'ticket:read','ticket:create','ticket:comment','ticket:manage',
                'lead:read','lead:manage',
                'proposal:read','proposal:manage',
                'form:read','form:submit','form:manage',
                'leave:request','leave:read','leave:approve',
                'land:read',
                'branding:read');
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a3', id from permissions
  where key in ('task:read','attendance:create','media:create','media:read',
                'safety:create','safety:read','issue:create','issue:read',
                'approval:create','approval:read','chat:read','chat:send',
                'drawing:read','rfi:create','rfi:read',
                'ticket:read','ticket:create','ticket:comment',
                'form:read','form:submit',
                'leave:request');
insert into role_permissions (role_id, permission_id)
  select '00000000-0000-0000-0000-0000000000a4', id from permissions
  where key in ('project:read','asset:read','handover:read','handover:accept',
                'report:read','media:read','rfi:read','inspection:read',
                'form:read','form:submit');

-- --- Organizations -------------------------------------------------------
insert into organizations (id, name, slug) values
  ('11111111-1111-1111-1111-111111111111','Acme Constructions','acme'),
  ('22222222-2222-2222-2222-222222222222','Globex Builders','globex')
on conflict do nothing;

-- --- SaaS subscriptions (phase 8) ----------------------------------------
-- Both demo orgs run on the Enterprise plan (unlimited seats/projects), so
-- entitlement enforcement is a no-op for the seeded fixtures and existing
-- suites are unaffected; tests that exercise limits switch a throwaway org's
-- plan explicitly.
insert into subscriptions (id, org_id, plan_code, status, seats, current_period_start, current_period_end) values
  ('5bce0001-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','enterprise','active',25, now(), now() + interval '30 days'),
  ('5bce0002-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','enterprise','active',10, now(), now() + interval '30 days')
on conflict (org_id) do nothing;

-- --- Users (synthetic; mirror what Supabase Auth would create) -----------
insert into app_users (id, display_name, email) values
  ('aaaaaaa1-0000-0000-0000-000000000001','Asha (Acme Owner)','owner@acme.test'),
  ('aaaaaaa1-0000-0000-0000-000000000002','Ravi (Acme Site Eng)','engineer@acme.test'),
  ('aaaaaaa1-0000-0000-0000-000000000003','Client A','client@acme.test'),
  ('aaaaaaa1-0000-0000-0000-000000000005','Devi (Acme Worker)','worker@acme.test'),
  ('bbbbbbb2-0000-0000-0000-000000000001','Bela (Globex Owner)','owner@globex.test')
on conflict do nothing;

-- --- Memberships ---------------------------------------------------------
insert into memberships (id, org_id, user_id, primary_role) values
  ('aaaa0001-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000001','OrganizationOwner'),
  ('aaaa0001-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000002','SiteEngineer'),
  ('aaaa0001-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000003','Client'),
  ('aaaa0001-0000-0000-0000-000000000005','11111111-1111-1111-1111-111111111111','aaaaaaa1-0000-0000-0000-000000000005','Worker'),
  ('bbbb0002-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','bbbbbbb2-0000-0000-0000-000000000001','OrganizationOwner')
on conflict do nothing;

-- Clients are project-scoped: they see only the projects they are enrolled on.
update memberships set project_scoped = true where primary_role = 'Client';

insert into membership_roles (membership_id, role_id) values
  ('aaaa0001-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1'),
  ('aaaa0001-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2'),
  ('aaaa0001-0000-0000-0000-000000000003','00000000-0000-0000-0000-0000000000a4'),
  ('aaaa0001-0000-0000-0000-000000000005','00000000-0000-0000-0000-0000000000a3'),
  ('bbbb0002-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1')
on conflict do nothing;

-- --- Projects (one per org) ----------------------------------------------
insert into projects (id, org_id, name, type, created_by) values
  ('aaaa0003-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Acme Tower A','commercial','aaaaaaa1-0000-0000-0000-000000000001'),
  ('bbbb0003-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','Globex Villa 1','residential','bbbbbbb2-0000-0000-0000-000000000001')
on conflict do nothing;

-- NOTE: the org Owner is deliberately NOT enrolled on this seeded project, so it
-- can serve as the canonical "org member who is not a project member" negative
-- control in the e2e suite. (A project created through the API auto-enrols its
-- creator — see ProjectsService.create — but this seeded row is inserted
-- directly.) Tests that need the Owner to act on this project enrol them first.
insert into project_members (org_id, project_id, user_id, project_role) values
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','aaaaaaa1-0000-0000-0000-000000000002','SiteEngineer'),
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','aaaaaaa1-0000-0000-0000-000000000003','Client'),
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','aaaaaaa1-0000-0000-0000-000000000005','Worker'),
  ('22222222-2222-2222-2222-222222222222','bbbb0003-0000-0000-0000-000000000001','bbbbbbb2-0000-0000-0000-000000000001','OrganizationOwner')
on conflict do nothing;

-- A site with a geofence (small box near Hyderabad) for attendance tests.
insert into sites (id, org_id, project_id, name, geo, geofence) values
  ('aaaa0004-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
   'aaaa0003-0000-0000-0000-000000000001','Acme Tower A — Site',
   ST_SetSRID(ST_MakePoint(78.4867, 17.3850), 4326)::geography,
   ST_SetSRID(
     ST_GeomFromText('POLYGON((78.485 17.384,78.488 17.384,78.488 17.386,78.485 17.386,78.485 17.384))'),
     4326)::geography)
on conflict do nothing;

insert into emergency_contacts (org_id, project_id, name, role, phone) values
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001',
   'Site Safety Officer','Safety Officer','+91-90000-00000')
on conflict do nothing;

insert into tasks (org_id, project_id, title, assignee_id, created_by) values
  ('11111111-1111-1111-1111-111111111111','aaaa0003-0000-0000-0000-000000000001','Pour foundation — Block A','aaaaaaa1-0000-0000-0000-000000000002','aaaaaaa1-0000-0000-0000-000000000001'),
  ('22222222-2222-2222-2222-222222222222','bbbb0003-0000-0000-0000-000000000001','Site survey — Villa 1',null,'bbbbbbb2-0000-0000-0000-000000000001');

-- Land register samples (0084). INVENTED plots, owners and values that only show
-- what the map looks like. They are not real survey numbers or guideline values.
insert into land_parcels (org_id, label, district, taluk, village, street, survey_no, subdivision_no, patta_no,
                          owner_name, owner_type, land_use, extent_sqm, geom, location, notes)
select '11111111-1111-1111-1111-111111111111', v.label, v.district, v.taluk, v.village, v.street, v.survey_no, v.sub,
       v.patta, v.owner_name, v.owner_type, v.land_use, v.extent, st_geomfromtext(v.wkt, 4326),
       st_centroid(st_geomfromtext(v.wkt, 4326)), 'Sample data. Not a real land record.'
  from (values
  ('Sample plot A','Chennai','Velachery','Velachery','Sample Main Road','SAMPLE-101','1','SAMPLE','Sample owner (not a real person)','private','residential',216,'MULTIPOLYGON(((80.2180000 12.9785000,80.2181106 12.9785000,80.2181106 12.9786627,80.2180000 12.9786627,80.2180000 12.9785000)))'),
  ('Sample plot B','Chennai','Velachery','Velachery','Sample Main Road','SAMPLE-101','2','SAMPLE','Sample owner (not a real person)','private','residential',216,'MULTIPOLYGON(((80.2181500 12.9785000,80.2182606 12.9785000,80.2182606 12.9786627,80.2181500 12.9786627,80.2181500 12.9785000)))'),
  ('Sample plot C','Chennai','Sholinganallur','Sholinganallur','Sample OMR Street','SAMPLE-220','','SAMPLE','Sample owner (not a real person)','company','commercial',2200,'MULTIPOLYGON(((80.2275000 12.9010000,80.2278686 12.9010000,80.2278686 12.9014973,80.2275000 12.9014973,80.2275000 12.9010000)))'),
  ('Sample plot D','Chengalpattu','Tambaram','Tambaram','Sample West Street','SAMPLE-45','3A','SAMPLE','Sample owner (not a real person)','private','residential',360,'MULTIPOLYGON(((80.1170000 12.9240000,80.1171382 12.9240000,80.1171382 12.9242170,80.1170000 12.9242170,80.1170000 12.9240000)))'),
  ('Sample plot E','Tiruvallur','Avadi','Avadi','Sample Lake Street','SAMPLE-310','','SAMPLE','Sample owner (not a real person)','government','institutional',4200,'MULTIPOLYGON(((80.1010000 13.1145000,80.1015534 13.1145000,80.1015534 13.1151329,80.1010000 13.1151329,80.1010000 13.1145000)))'),
  ('Sample plot F','Kancheepuram','Sriperumbudur','Sriperumbudur','Sample SIPCOT Road','SAMPLE-512','1B','SAMPLE','Sample owner (not a real person)','private','industrial',8800,'MULTIPOLYGON(((79.9500000 12.9680000,79.9507375 12.9680000,79.9507375 12.9689946,79.9500000 12.9689946,79.9500000 12.9680000)))')
  ) as v(label, district, taluk, village, street, survey_no, sub, patta, owner_name, owner_type, land_use, extent, wkt)
on conflict do nothing;
insert into guideline_rates (org_id, district, village, rate, unit, effective_from, source_ref) values
  ('11111111-1111-1111-1111-111111111111','Chennai','Velachery',1000,'sqft','2020-01-01','SAMPLE. Not a real guideline value'),
  ('11111111-1111-1111-1111-111111111111','Chennai','Sholinganallur',2000,'sqft','2020-01-01','SAMPLE. Not a real guideline value'),
  ('11111111-1111-1111-1111-111111111111','Chengalpattu','Tambaram',500,'sqft','2020-01-01','SAMPLE. Not a real guideline value');

-- Sample public holidays for Acme (phase 7 — 0055). Dates chosen to avoid the
-- ranges the leave e2e exercises.
insert into holidays (org_id, holiday_date, name, created_by) values
  ('11111111-1111-1111-1111-111111111111','2026-01-01','New Year''s Day','aaaaaaa1-0000-0000-0000-000000000001'),
  ('11111111-1111-1111-1111-111111111111','2026-12-25','Year-end Holiday','aaaaaaa1-0000-0000-0000-000000000001')
on conflict do nothing;
