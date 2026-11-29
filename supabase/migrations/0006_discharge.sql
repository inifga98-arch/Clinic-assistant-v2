-- Dar de baja: discharge a patient (docs/superpowers/specs/2026-11-29-baja-design.md).
-- Owner: Person 1. Additive: two nullable columns, one more plan status, one function.
-- Apply before merging the code that calls discharge_patient().

alter table patients add column discharged_at timestamptz;     -- last discharge; kept if the patient returns
alter table patients add column discharge_reason text;         -- "Cumplió objetivos", … or the therapist's words

-- A discharge ends the active plan without a new one replacing it.
alter table plans drop constraint plans_status_check;
alter table plans add constraint plans_status_check check (status in ('active', 'superseded', 'ended'));

-- One atomic discharge, only while the patient is still active. Returns when it happened, or
-- null if the patient was not active (a double tap, or someone else discharged them first).
create or replace function discharge_patient(p_patient uuid, p_reason text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_at timestamptz := now();
begin
  update patients
     set status = 'discharged', discharged_at = v_at, discharge_reason = left(p_reason, 200)
   where id = p_patient and status = 'active';
  if not found then
    return null;
  end if;
  update plans
     set status = 'ended', end_date = (v_at at time zone 'America/Mexico_City')::date
   where patient_id = p_patient and status = 'active';
  update reminders
     set status = 'cancelled'
   where patient_id = p_patient and status = 'scheduled';
  return v_at;
end $$;

revoke execute on function discharge_patient(uuid, text) from public, anon, authenticated;
grant execute on function discharge_patient(uuid, text) to service_role;
