-- 005_security.sql — privilege hardening found by testing (2026-12-28)
-- 1) students could PATCH their own edu_profiles.role to 'teacher' (privilege escalation)
--    because the guard trigger is SECURITY DEFINER, so current_user was always the owner.
--    Column-level grants are the reliable fix: only these columns may be updated by clients.

revoke update on public.edu_profiles from authenticated;
revoke update on public.edu_profiles from anon;
grant update (full_name, phone, theme) on public.edu_profiles to authenticated;

-- 2) RLS keyed on teacher_id = auth.uid() alone let any user insert a class or an exam
--    (a student injected a published exam into a real class). Teacher policies now require the teacher role.

alter policy edu_classes_teacher_all on public.edu_classes
  using (teacher_id = auth.uid() and public.edu_role() = 'teacher')
  with check (teacher_id = auth.uid() and public.edu_role() = 'teacher');

alter policy edu_exams_teacher_all on public.edu_exams
  using (teacher_id = auth.uid() and public.edu_role() = 'teacher')
  with check (teacher_id = auth.uid() and public.edu_role() = 'teacher');

alter policy edu_lessons_teacher_all on public.edu_lessons
  using (teacher_id = auth.uid() and public.edu_role() = 'teacher')
  with check (teacher_id = auth.uid() and public.edu_role() = 'teacher');

alter policy edu_q_teacher_all on public.edu_questions
  using (exists (select 1 from public.edu_exams e where e.id = edu_questions.exam_id and e.teacher_id = auth.uid()) and public.edu_role() = 'teacher')
  with check (exists (select 1 from public.edu_exams e where e.id = edu_questions.exam_id and e.teacher_id = auth.uid()) and public.edu_role() = 'teacher');

alter policy edu_att_teacher_all on public.edu_attendance
  using (exists (select 1 from public.edu_lessons l where l.id = edu_attendance.lesson_id and l.teacher_id = auth.uid()) and public.edu_role() = 'teacher')
  with check (exists (select 1 from public.edu_lessons l where l.id = edu_attendance.lesson_id and l.teacher_id = auth.uid()) and public.edu_role() = 'teacher');

alter policy edu_ans_teacher_all on public.edu_answers
  using (exists (select 1 from public.edu_attempts a join public.edu_exams e on e.id = a.exam_id where a.id = edu_answers.attempt_id and e.teacher_id = auth.uid()) and public.edu_role() = 'teacher')
  with check (exists (select 1 from public.edu_attempts a join public.edu_exams e on e.id = a.exam_id where a.id = edu_answers.attempt_id and e.teacher_id = auth.uid()) and public.edu_role() = 'teacher');

alter policy edu_cs_teacher_all on public.edu_class_students
  using (public.edu_teaches_class(class_id) and public.edu_role() = 'teacher')
  with check (public.edu_teaches_class(class_id) and public.edu_role() = 'teacher');

-- 3) keep the guard trigger as defence in depth (blocks role/login_code/email changes from the API)

create or replace function public.edu_profiles_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- This function is SECURITY DEFINER, so current_user is the owner inside it.
  -- A direct PostgREST update runs as 'authenticated'/'anon'; only those are blocked
  -- from changing role, login_code or email. Trusted definer functions (add students,
  -- resets) and service_role keep working.
  if current_user in ('authenticated','anon') then
    if new.role is distinct from old.role then new.role := old.role; end if;
    if new.login_code is distinct from old.login_code then new.login_code := old.login_code; end if;
    if new.email is distinct from old.email then new.email := old.email; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
