-- Patient self-completion of details (docs/handoff/cherub.md §3,
-- docs/superpowers/specs/2026-12-04-patient-finish-design.md). Owner: Person 3.
-- Additive: four nullable columns, nothing else changes. Live code ignores them until the
-- patient-finish branch is merged. Run in the Supabase SQL editor BEFORE merging, then
-- supabase/tests/0004_check.sql.
-- Numbered 0004 because that slot was reserved for it; it doesn't depend on 0005 or 0006.

alter table patients add column if not exists emergency_contact_name text;
alter table patients add column if not exists emergency_contact_relationship text;
alter table patients add column if not exists emergency_contact_phone text;            -- E.164
alter table patients add column if not exists details_asked_at timestamptz;            -- asked once
