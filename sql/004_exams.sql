-- 004_exams.sql — Phase 5: exams and assignments
begin;

create table if not exists public.edu_exams (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.edu_classes(id) on delete cascade,
  teacher_id   uuid not null references public.edu_profiles(id) on delete cascade,
  title        text not null,
  instructions text,
  kind         text not null default 'exam' check (kind in ('exam','homework')),
  duration_min integer not null default 30 check (duration_min between 1 and 300),
  starts_at    timestamptz,
  ends_at      timestamptz,
  shuffle      boolean not null default false,
  attempts_allowed integer not null default 1 check (attempts_allowed between 1 and 10),
  show_answers boolean not null default true,
  status       text not null default 'draft' check (status in ('draft','published','closed')),
  created_at   timestamptz not null default now()
);
create index if not exists edu_exams_class_idx on public.edu_exams(class_id);

create table if not exists public.edu_questions (
  id        uuid primary key default gen_random_uuid(),
  exam_id   uuid not null references public.edu_exams(id) on delete cascade,
  position  int not null default 1,
  type      text not null check (type in ('mcq','truefalse','short','ordering','matching','essay','image')),
  text      text not null,
  data      jsonb not null default '{}'::jsonb,
  marks     numeric not null default 1 check (marks between 0.5 and 100),
  created_at timestamptz not null default now()
);
create index if not exists edu_questions_exam_idx on public.edu_questions(exam_id, position);

create table if not exists public.edu_attempts (
  id           uuid primary key default gen_random_uuid(),
  exam_id      uuid not null references public.edu_exams(id) on delete cascade,
  student_id   uuid not null references public.edu_profiles(id) on delete cascade,
  started_at   timestamptz not null default now(),
  expires_at   timestamptz,
  submitted_at timestamptz,
  score        numeric,
  max_score    numeric,
  status       text not null default 'in_progress' check (status in ('in_progress','submitted','marked')),
  order_ids    jsonb,
  unique (exam_id, student_id, started_at)
);
create index if not exists edu_attempts_exam_idx on public.edu_attempts(exam_id);
create index if not exists edu_attempts_student_idx on public.edu_attempts(student_id);

create table if not exists public.edu_answers (
  attempt_id  uuid not null references public.edu_attempts(id) on delete cascade,
  question_id uuid not null references public.edu_questions(id) on delete cascade,
  answer      jsonb not null default '{}'::jsonb,
  auto_score  numeric,
  manual_score numeric,
  feedback    text,
  updated_at  timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

alter table public.edu_exams     enable row level security;
alter table public.edu_questions enable row level security;
alter table public.edu_attempts  enable row level security;
alter table public.edu_answers   enable row level security;

-- exams
drop policy if exists edu_exams_teacher_all on public.edu_exams;
create policy edu_exams_teacher_all on public.edu_exams for all to authenticated
  using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

drop policy if exists edu_exams_student_select on public.edu_exams;
create policy edu_exams_student_select on public.edu_exams for select to authenticated
  using (status = 'published' and public.edu_in_class(class_id));

-- questions
drop policy if exists edu_q_teacher_all on public.edu_questions;
create policy edu_q_teacher_all on public.edu_questions for all to authenticated
  using (exists (select 1 from public.edu_exams e where e.id = exam_id and e.teacher_id = auth.uid()))
  with check (exists (select 1 from public.edu_exams e where e.id = exam_id and e.teacher_id = auth.uid()));

drop policy if exists edu_q_student_select on public.edu_questions;
create policy edu_q_student_select on public.edu_questions for select to authenticated
  using (exists (select 1 from public.edu_exams e where e.id = exam_id and e.status = 'published' and public.edu_in_class(e.class_id)));

-- attempts
drop policy if exists edu_att_teacher_select on public.edu_attempts;
create policy edu_att_teacher_select on public.edu_attempts for select to authenticated
  using (exists (select 1 from public.edu_exams e where e.id = exam_id and e.teacher_id = auth.uid()));

drop policy if exists edu_att_teacher_update on public.edu_attempts;
create policy edu_att_teacher_update on public.edu_attempts for update to authenticated
  using (exists (select 1 from public.edu_exams e where e.id = exam_id and e.teacher_id = auth.uid()))
  with check (exists (select 1 from public.edu_exams e where e.id = exam_id and e.teacher_id = auth.uid()));

drop policy if exists edu_att_student_select on public.edu_attempts;
create policy edu_att_student_select on public.edu_attempts for select to authenticated
  using (student_id = auth.uid());

-- answers
drop policy if exists edu_ans_teacher_all on public.edu_answers;
create policy edu_ans_teacher_all on public.edu_answers for all to authenticated
  using (exists (select 1 from public.edu_attempts a join public.edu_exams e on e.id = a.exam_id
                 where a.id = attempt_id and e.teacher_id = auth.uid()))
  with check (exists (select 1 from public.edu_attempts a join public.edu_exams e on e.id = a.exam_id
                 where a.id = attempt_id and e.teacher_id = auth.uid()));

drop policy if exists edu_ans_student_select on public.edu_answers;
create policy edu_ans_student_select on public.edu_answers for select to authenticated
  using (exists (select 1 from public.edu_attempts a where a.id = attempt_id and a.student_id = auth.uid()));

grant select, insert, update, delete on public.edu_exams, public.edu_questions, public.edu_attempts, public.edu_answers to authenticated;

-- ============ helpers ============
create or replace function public.edu_norm(t text) returns text
language sql immutable as $$
  select regexp_replace(
           translate(lower(coalesce(t, '')), U&'\064B\064C\064D\064E\064F\0650\0651\0652\0670\0640', ''),
           '[.,;:!?\u061F\u060C\u061B"''()\[\]{}<>]', '', 'g');
$$;

-- ============ start an attempt ============
create or replace function public.edu_exam_start(p_exam_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  e public.edu_exams; a public.edu_attempts; cnt int; v_order jsonb; v_exp timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into e from public.edu_exams where id = p_exam_id;
  if e.id is null then raise exception 'exam_not_found'; end if;
  if e.status <> 'published' then raise exception 'exam_not_open'; end if;
  if not public.edu_in_class(e.class_id) then raise exception 'not_in_class'; end if;
  if e.starts_at is not null and now() < e.starts_at then raise exception 'exam_not_started'; end if;
  if e.ends_at is not null and now() > e.ends_at then raise exception 'exam_ended'; end if;

  -- resume an open attempt
  select * into a from public.edu_attempts
   where exam_id = e.id and student_id = auth.uid() and status = 'in_progress'
   order by started_at desc limit 1;
  if a.id is not null then
    return jsonb_build_object('attempt_id', a.id, 'expires_at', a.expires_at, 'resumed', true, 'order_ids', a.order_ids);
  end if;

  select count(*) into cnt from public.edu_attempts where exam_id = e.id and student_id = auth.uid();
  if cnt >= e.attempts_allowed then raise exception 'no_attempts_left'; end if;

  select coalesce(jsonb_agg(q.id order by q.position), '[]'::jsonb) into v_order
    from public.edu_questions q where q.exam_id = e.id;
  if e.shuffle then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_order
      from (select jsonb_array_elements(v_order) as x order by random()) s;
  end if;

  v_exp := now() + make_interval(mins => e.duration_min);
  if e.ends_at is not null and v_exp > e.ends_at then v_exp := e.ends_at; end if;

  insert into public.edu_attempts(exam_id, student_id, expires_at, order_ids)
  values (e.id, auth.uid(), v_exp, v_order)
  returning * into a;

  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'student', 'exam_started', jsonb_build_object('exam_id', e.id, 'attempt_id', a.id));

  return jsonb_build_object('attempt_id', a.id, 'expires_at', a.expires_at, 'resumed', false, 'order_ids', a.order_ids);
end $$;

-- ============ save one answer (autosave) ============
create or replace function public.edu_exam_save(p_attempt_id uuid, p_question_id uuid, p_answer jsonb)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare a public.edu_attempts;
begin
  select * into a from public.edu_attempts where id = p_attempt_id;
  if a.id is null then raise exception 'attempt_not_found'; end if;
  if a.student_id <> auth.uid() then raise exception 'not_your_attempt'; end if;
  if a.status <> 'in_progress' then raise exception 'attempt_closed'; end if;
  if not exists (select 1 from public.edu_questions q where q.id = p_question_id and q.exam_id = a.exam_id) then
    raise exception 'question_not_in_exam';
  end if;
  insert into public.edu_answers(attempt_id, question_id, answer, updated_at)
  values (p_attempt_id, p_question_id, coalesce(p_answer, '{}'::jsonb), now())
  on conflict (attempt_id, question_id) do update set answer = excluded.answer, updated_at = now();
end $$;

-- ============ submit + auto mark ============
create or replace function public.edu_exam_submit(p_attempt_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  a public.edu_attempts; q record; ans jsonb; sc numeric; total numeric := 0; mx numeric := 0;
  v_correct jsonb; v_got numeric; v_manual boolean := false;
begin
  select * into a from public.edu_attempts where id = p_attempt_id;
  if a.id is null then raise exception 'attempt_not_found'; end if;
  if a.student_id <> auth.uid() then raise exception 'not_your_attempt'; end if;
  if a.status <> 'in_progress' then
    return jsonb_build_object('score', a.score, 'max', a.max_score, 'already', true);
  end if;

  for q in select * from public.edu_questions where exam_id = a.exam_id loop
    mx := mx + q.marks;
    select answer into ans from public.edu_answers where attempt_id = a.id and question_id = q.id;
    ans := coalesce(ans, '{}'::jsonb);

    if q.type = 'mcq' then
      v_got := case when coalesce((ans->>'choice')::int, -1) = coalesce((q.data->>'correct')::int, -2) then q.marks else 0 end;
    elsif q.type = 'truefalse' then
      v_got := case when coalesce((ans->>'value')::boolean, false) = coalesce((q.data->>'correct')::boolean, true) then q.marks else 0 end;
    elsif q.type = 'ordering' then
      v_got := case when (ans->'order') = (q.data->'correct_order') then q.marks else 0 end;
    elsif q.type = 'matching' then
      v_got := case when (ans->'pairs') = (q.data->'correct_pairs') then q.marks else 0 end;
    elsif q.type = 'short' then
      v_correct := coalesce(q.data->'accepted', '[]'::jsonb);
      v_got := case when exists (
                 select 1 from jsonb_array_elements_text(v_correct) acc
                 where public.edu_norm(acc) = public.edu_norm(ans->>'text')
                   and public.edu_norm(ans->>'text') <> ''
               ) then q.marks else 0 end;
    else
      v_got := null; v_manual := true;   -- essay / image: manual marking
    end if;

    insert into public.edu_answers(attempt_id, question_id, answer, auto_score, updated_at)
    values (a.id, q.id, ans, v_got, now())
    on conflict (attempt_id, question_id) do update set auto_score = excluded.auto_score, updated_at = now();

    if v_got is not null then total := total + v_got; end if;
  end loop;

  update public.edu_attempts
     set submitted_at = now(), score = total, max_score = mx,
         status = case when v_manual then 'submitted' else 'marked' end
   where id = a.id;

  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'student', 'exam_submitted', jsonb_build_object('exam_id', a.exam_id, 'attempt_id', a.id, 'score', total));

  return jsonb_build_object('score', total, 'max', mx, 'needs_manual', v_manual);
end $$;

grant execute on function public.edu_exam_start(uuid) to authenticated;
grant execute on function public.edu_exam_save(uuid, uuid, jsonb) to authenticated;
grant execute on function public.edu_exam_submit(uuid) to authenticated;

commit;
