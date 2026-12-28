-- 007_hardening.sql — حواجز ضد الحذف/التعديل الجماعي غير المقصود
-- 1) أي جلسة معلم أو طالب لا تستطيع حذف أو تعديل أكثر من صف واحد في أمر واحد.
--    (service_role والعمليات الإدارية فقط تُستثنى، ومنها دوال الحذف المعتمدة تحت.)
-- 2) الحذف من جلسات المعلم/الطالب ممنوع تمامًا على الجداول مباشرة،
--    وبيمرّ فقط عبر دوال تأخذ معرّفًا صريحًا وتتحقق من الملكية.

-- ---------- الحاجز ----------
create or replace function public.edu_guard_bulk() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; claims text;
begin
  claims := coalesce(current_setting('request.jwt.claims', true), '');
  if claims like '%"role":"service_role"%'
     or coalesce(current_setting('edu.bulk_ok', true), 'off') = 'on' then
    return null;
  end if;
  if tg_op = 'DELETE' then
    select count(*) into n from old_rows;
  else
    select count(*) into n from new_rows;
  end if;
  if n > 1 then
    raise exception 'bulk_operation_blocked: % على % لمس % صف', tg_op, tg_table_name, n
      using hint = 'حدّد صفًا واحدًا بمعرّفه، أو استخدم دالة الحذف المعتمدة';
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['edu_profiles','edu_classes','edu_class_students','edu_lessons',
                            'edu_attendance','edu_exams','edu_questions','edu_attempts',
                            'edu_answers','edu_materials','edu_messages','edu_events'] loop
    execute format('drop trigger if exists %I on public.%I', 'edu_guard_del_' || t, t);
    execute format('create trigger %I after delete on public.%I referencing old table as old_rows for each statement execute function public.edu_guard_bulk()', 'edu_guard_del_' || t, t);
    execute format('drop trigger if exists %I on public.%I', 'edu_guard_upd_' || t, t);
    execute format('create trigger %I after update on public.%I referencing new table as new_rows for each statement execute function public.edu_guard_bulk()', 'edu_guard_upd_' || t, t);
  end loop;
end $$;

-- ---------- الحذف يبقى عبر دوال بمعرّف صريح ----------
revoke delete on public.edu_profiles, public.edu_classes, public.edu_class_students,
      public.edu_lessons, public.edu_attendance, public.edu_exams, public.edu_questions,
      public.edu_attempts, public.edu_answers, public.edu_materials, public.edu_messages,
      public.edu_events from authenticated, anon;

create or replace function public.edu_delete_class(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.edu_teaches_class(p_id) then raise exception 'not_allowed'; end if;
  perform set_config('edu.bulk_ok', 'on', true);
  delete from public.edu_classes where id = p_id;
end $$;

create or replace function public.edu_delete_lesson(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  select exists(select 1 from public.edu_lessons l where l.id = p_id
                and public.edu_teaches_class(l.class_id) and public.edu_role() = 'teacher') into ok;
  if not ok then raise exception 'not_allowed'; end if;
  perform set_config('edu.bulk_ok', 'on', true);
  delete from public.edu_lessons where id = p_id;
end $$;

create or replace function public.edu_delete_exam(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  select exists(select 1 from public.edu_exams e where e.id = p_id
                and public.edu_teaches_class(e.class_id) and public.edu_role() = 'teacher') into ok;
  if not ok then raise exception 'not_allowed'; end if;
  perform set_config('edu.bulk_ok', 'on', true);
  delete from public.edu_exams where id = p_id;
end $$;

create or replace function public.edu_delete_question(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  select exists(select 1 from public.edu_questions q join public.edu_exams e on e.id = q.exam_id
                where q.id = p_id and public.edu_teaches_class(e.class_id) and public.edu_role() = 'teacher') into ok;
  if not ok then raise exception 'not_allowed'; end if;
  perform set_config('edu.bulk_ok', 'on', true);
  delete from public.edu_questions where id = p_id;
end $$;

create or replace function public.edu_delete_material(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  select exists(select 1 from public.edu_materials m where m.id = p_id
                and public.edu_teaches_class(m.class_id) and public.edu_role() = 'teacher') into ok;
  if not ok then raise exception 'not_allowed'; end if;
  perform set_config('edu.bulk_ok', 'on', true);
  delete from public.edu_materials where id = p_id;
end $$;

create or replace function public.edu_remove_student(p_class_id uuid, p_student_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.edu_teaches_class(p_class_id) and public.edu_role() = 'teacher') then
    raise exception 'not_allowed';
  end if;
  perform set_config('edu.bulk_ok', 'on', true);
  delete from public.edu_class_students where class_id = p_class_id and student_id = p_student_id;
end $$;

grant execute on function public.edu_delete_class(uuid), public.edu_delete_lesson(uuid),
      public.edu_delete_exam(uuid), public.edu_delete_question(uuid),
      public.edu_delete_material(uuid), public.edu_remove_student(uuid, uuid) to authenticated;
