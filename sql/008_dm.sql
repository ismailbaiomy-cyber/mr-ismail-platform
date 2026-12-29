-- 008_dm.sql — رسايل خاصة بين المعلم وطالبه (1:1)
-- كل محادثة بين معلم وطالب واحد. الطالب يشوف محادثاته هو بس،
-- والمعلم يشوف محادثاته هو بس. الكتابة كلها عبر دوال محمية.

create table if not exists public.edu_dm_threads (
  id         uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.edu_profiles(id) on delete cascade,
  student_id uuid not null references public.edu_profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (teacher_id, student_id)
);
create index if not exists edu_dm_threads_student_idx on public.edu_dm_threads(student_id);
create index if not exists edu_dm_threads_teacher_idx on public.edu_dm_threads(teacher_id);

create table if not exists public.edu_dm_messages (
  id         bigserial primary key,
  thread_id  uuid not null references public.edu_dm_threads(id) on delete cascade,
  sender_id  uuid not null references public.edu_profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_by_teacher boolean not null default false,
  read_by_student boolean not null default false
);
create index if not exists edu_dm_messages_thread_idx on public.edu_dm_messages(thread_id, created_at);

alter table public.edu_dm_threads enable row level security;
alter table public.edu_dm_messages enable row level security;

drop policy if exists edu_dm_threads_own on public.edu_dm_threads;
create policy edu_dm_threads_own on public.edu_dm_threads for select to authenticated
  using (teacher_id = auth.uid() or student_id = auth.uid());

drop policy if exists edu_dm_msg_own on public.edu_dm_messages;
create policy edu_dm_msg_own on public.edu_dm_messages for select to authenticated
  using (exists (select 1 from public.edu_dm_threads t
                 where t.id = thread_id and (t.teacher_id = auth.uid() or t.student_id = auth.uid())));

-- كل الكتابة من الدوال فقط
revoke insert, update, delete on public.edu_dm_threads from authenticated, anon;
revoke insert, update, delete on public.edu_dm_messages from authenticated, anon;
grant select on public.edu_dm_threads, public.edu_dm_messages to authenticated;

-- المعلم يعرف يكلّم طالب مسجّل في فصله
create or replace function public.edu_teaches_student(p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.edu_class_students m
    join public.edu_classes c on c.id = m.class_id
    where m.student_id = p_student and c.teacher_id = auth.uid()
  );
$$;

-- فتح محادثة (للمعلم فقط) — بيرجّع معرّف المحادثة
create or replace function public.edu_dm_open(p_student uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if public.edu_role() <> 'teacher' then raise exception 'not_allowed'; end if;
  if not public.edu_teaches_student(p_student) then raise exception 'not_your_student'; end if;
  select id into t from public.edu_dm_threads where teacher_id = auth.uid() and student_id = p_student;
  if t is null then
    insert into public.edu_dm_threads(teacher_id, student_id) values (auth.uid(), p_student)
    returning id into t;
  end if;
  return t;
end $$;

-- إرسال رسالة
create or replace function public.edu_dm_send(p_thread uuid, p_body text) returns public.edu_dm_messages
language plpgsql volatile security definer set search_path = public as $$
declare t public.edu_dm_threads; m public.edu_dm_messages; body text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  body := btrim(coalesce(p_body, ''));
  if body = '' then raise exception 'empty_message'; end if;
  if char_length(body) > 4000 then raise exception 'too_long'; end if;
  select * into t from public.edu_dm_threads where id = p_thread;
  if t.id is null then raise exception 'thread_not_found'; end if;
  if auth.uid() not in (t.teacher_id, t.student_id) then raise exception 'not_allowed'; end if;

  insert into public.edu_dm_messages(thread_id, sender_id, body,
                                     read_by_teacher, read_by_student)
  values (t.id, auth.uid(), body,
          auth.uid() = t.teacher_id, auth.uid() = t.student_id)
  returning * into m;
  return m;
end $$;

-- تعليم المحادثة كمقروءة (للطرف المستلِم فقط)
create or replace function public.edu_dm_mark_read(p_thread uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare t public.edu_dm_threads;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into t from public.edu_dm_threads where id = p_thread;
  if t.id is null then raise exception 'thread_not_found'; end if;
  if auth.uid() = t.teacher_id then
    update public.edu_dm_messages set read_by_teacher = true
      where thread_id = t.id and sender_id <> auth.uid() and not read_by_teacher;
  elsif auth.uid() = t.student_id then
    update public.edu_dm_messages set read_by_student = true
      where thread_id = t.id and sender_id <> auth.uid() and not read_by_student;
  else
    raise exception 'not_allowed';
  end if;
end $$;

-- صندوق الرسايل: محادثاتي + آخر رسالة + عدد غير المقروء
create or replace function public.edu_dm_inbox() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); res jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select coalesce(jsonb_agg(row_to_json(x) order by x.last_at desc), '[]'::jsonb) into res
  from (
    select t.id as thread_id,
           t.teacher_id, t.student_id,
           case when t.teacher_id = me then sp.full_name else tp.full_name end as peer_name,
           case when t.teacher_id = me then 'student' else 'teacher' end as peer_role,
           coalesce(last.body, '') as last_body,
           last.created_at as last_at,
           coalesce(unread.n, 0) as unread
    from public.edu_dm_threads t
    join public.edu_profiles tp on tp.id = t.teacher_id
    join public.edu_profiles sp on sp.id = t.student_id
    left join lateral (
      select m.body, m.created_at from public.edu_dm_messages m
      where m.thread_id = t.id order by m.created_at desc limit 1
    ) last on true
    left join lateral (
      select count(*) as n from public.edu_dm_messages m
      where m.thread_id = t.id and m.sender_id <> me
        and ((t.teacher_id = me and not m.read_by_teacher) or (t.student_id = me and not m.read_by_student))
    ) unread on true
    where t.teacher_id = me or t.student_id = me
  ) x;
  return res;
end $$;

grant execute on function public.edu_teaches_student(uuid), public.edu_dm_open(uuid),
      public.edu_dm_send(uuid, text), public.edu_dm_mark_read(uuid), public.edu_dm_inbox() to authenticated;

-- نفس حاجز الحذف/التعديل الجماعي على الجداول الجديدة
drop trigger if exists edu_guard_del_edu_dm_messages on public.edu_dm_messages;
create trigger edu_guard_del_edu_dm_messages after delete on public.edu_dm_messages
  referencing old table as old_rows for each statement execute function public.edu_guard_bulk();
drop trigger if exists edu_guard_del_edu_dm_threads on public.edu_dm_threads;
create trigger edu_guard_del_edu_dm_threads after delete on public.edu_dm_threads
  referencing old table as old_rows for each statement execute function public.edu_guard_bulk();

-- التحديث التلقائي
do $$
begin
  begin
    alter publication supabase_realtime add table public.edu_dm_messages;
  exception when duplicate_object then null;
  end;
end $$;
