-- Staff roles for clinic onboarding (docs/superpowers/specs/2026-11-29-clinic-onboarding-design.md).
-- Owner: Person 1. Additive: existing rows become therapists, not admins; live code is unaffected.
-- 0004 is reserved for Cherub's patient details (docs/handoff/cherub.md).

-- `therapists` holds every clinic staff member. A coordinator uses the CRM only.
alter table therapists
  add column role text not null default 'therapist' check (role in ('therapist', 'coordinator'));

-- May add, edit and deactivate staff and import patients in the CRM.
alter table therapists
  add column is_admin boolean not null default false;

-- A coordinator has no WhatsApp number in Bitácora, so the router (which recognises an active
-- therapist by phone) can never give them the therapist menu.
alter table therapists
  add constraint therapists_coordinator_no_phone check (role = 'therapist' or phone is null);

-- A coordinator's only way in is the CRM login (magic link by email).
alter table therapists
  add constraint therapists_coordinator_email check (role = 'therapist' or email is not null);

comment on table therapists is 'Clinic staff: therapists (WhatsApp + CRM) and coordinators (CRM only).';
