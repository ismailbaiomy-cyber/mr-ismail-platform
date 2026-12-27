-- 003_live.sql — Phase 3: live classroom (messages, attendance on join/leave, lesson state)
begin;

create table if not exists public.edu_messages (
  id         bigserial primary key,
  lesson_id  uuid not null references public.edu_lessons(id) on delete cascade,
  sender_id  uuid not null references public.edu_profiles(id) on delete cascade,
  sender_name text,
  body       text not null,
  kind       text not null default 'text' check (kind in ('text','system')),
  created_at timestamptz not null default now()
);
create index if not exists edu_messages_lesson_idx on public.edu_messages(lesson_id, created_at);

alter table public.edu_messages enable row level security;

drop policy if exists edu_msg_select on public.edu_messages;
create policy edu_msg_select on public.edu_messages for select to authenticated
  using (exists (select 1 from public.edu_lessons l where l.id = lesson_id
                 and (l.teacher_id = auth.uid() or public.edu_in_class(l.class_id))));

drop policy if exists edu_msg_insert on public.edu_messages;
create policy edu_msg_insert on public.edu_messages for insert to authenticated
  with check (sender_id = auth.uid() and exists (
      select 1 from public.edu_lessons l join public.edu_classes c on c.id = l.class_id
      where l.id = lesson_id and (
        l.teacher_id = auth.uid()
        or (public.edu_in_class(l.class_id) and c.chat_mode = 'all'))));

grant select, insert on public.edu_messages to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------- join / leave / end ----------------
create or replace function public.edu_lesson_join(p_lesson_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  l public.edu_lessons; st text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into l from public.edu_lessons where id = p_lesson_id;
  if l.id is null then raise exception 'lesson_not_found'; end if;

  if l.teacher_id = auth.uid() then
    update public.edu_lessons set status = 'live' where id = l.id and status = 'scheduled';
    return jsonb_build_object('role','teacher');
  end if;

  if not public.edu_in_class(l.class_id) then raise exception 'not_in_class'; end if;
  if exists (select 1 from public.edu_class_students m
             where m.class_id = l.class_id and m.student_id = auth.uid() and m.status = 'blocked') then
    raise exception 'blocked_from_class';
  end if;

  st := case when l.starts_at is not null and now() > l.starts_at + interval '10 minutes'
             then 'late' else 'present' end;

  insert into public.edu_attendance(lesson_id, student_id, joined_at, status)
  values (l.id, auth.uid(), now(), st)
  on conflict (lesson_id, student_id) do update
    set joined_at = coalesce(public.edu_attendance.joined_at, now()),
        left_at   = null,
        status    = case when public.edu_attendance.status in ('absent') then excluded.status
                         else public.edu_attendance.status end,
        updated_at = now();

  return jsonb_build_object('role','student','status',st);
end $$;

create or replace function public.edu_lesson_leave(p_lesson_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.edu_attendance
     set left_at = now(), updated_at = now()
   where lesson_id = p_lesson_id and student_id = auth.uid();
end $$;

create or replace function public.edu_lesson_end(p_lesson_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare l public.edu_lessons;
begin
  select * into l from public.edu_lessons where id = p_lesson_id;
  if l.id is null then raise exception 'lesson_not_found'; end if;
  if l.teacher_id <> auth.uid() then raise exception 'not_your_lesson'; end if;
  update public.edu_lessons set status = 'ended' where id = l.id;
  update public.edu_attendance set left_at = coalesce(left_at, now()), updated_at = now()
   where lesson_id = l.id;
  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'teacher', 'lesson_ended', jsonb_build_object('lesson_id', l.id));
end $$;

-- teacher removes a student from the room (block from class + attendance left)
create or replace function public.edu_lesson_kick(p_lesson_id uuid, p_student_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare l public.edu_lessons;
begin
  select * into l from public.edu_lessons where id = p_lesson_id;
  if l.id is null then raise exception 'lesson_not_found'; end if;
  if l.teacher_id <> auth.uid() then raise exception 'not_your_lesson'; end if;
  update public.edu_class_students set status = 'blocked'
   where class_id = l.class_id and student_id = p_student_id;
  update public.edu_attendance set left_at = now(), updated_at = now()
   where lesson_id = l.id and student_id = p_student_id;
  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'teacher', 'student_blocked',
          jsonb_build_object('lesson_id', l.id, 'student_id', p_student_id));
end $$;

grant execute on function public.edu_lesson_join(uuid) to authenticated;
grant execute on function public.edu_lesson_leave(uuid) to authenticated;
grant execute on function public.edu_lesson_end(uuid) to authenticated;
grant execute on function public.edu_lesson_kick(uuid, uuid) to authenticated;

commit;
