-- Checks for migration 0004 (patient details). Safe on the shared database: everything runs
-- inside one transaction that is rolled back at the end. Any failure raises an error; success
-- means every check passed. Run in the Supabase SQL editor AFTER 0004_patient_details.sql.
-- Never remove the begin/rollback.
begin;

do $$
declare
  clinic constant uuid := '00000000-0000-4000-8000-000000000001';
  fresh uuid; n int;
begin
  insert into patients (clinic_id, full_name, phone, dob)
  values (clinic, 'Paciente Prueba Datos', '+5215500000998', '1991-03-14')
  returning id into fresh;

  update patients
     set emergency_contact_name = 'Rosa Méndez', emergency_contact_relationship = 'madre',
         emergency_contact_phone = '+5215511112222', details_asked_at = now()
   where id = fresh;
  if (select emergency_contact_phone from patients where id = fresh) = '+5215511112222'
     and (select details_asked_at from patients where id = fresh) is not null
  then raise notice 'PASS new columns store values';
  else raise exception 'FAIL new columns'; end if;

  -- The app saves with "where <column> is null", so a filled field is never overwritten.
  update patients set dob = '2000-01-01' where id = fresh and dob is null;
  get diagnostics n = row_count;
  if n = 0 and (select dob from patients where id = fresh) = '1991-03-14'
  then raise notice 'PASS filled dob is not overwritten';
  else raise exception 'FAIL dob overwritten'; end if;
end $$;

rollback;
