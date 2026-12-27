-- ============================================================
-- منصة مستر إسماعيل بيومي التعليمية — Schema v1 (Phases 1-2)
-- All objects are prefixed edu_ so they can live beside the
-- licensing system in the same Supabase project.
-- ============================================================
begin;

create extension if not exists pgcrypto;

-- ---------- teacher allowlist ----------
create table if not exists public.edu_teachers (
  email     text primary key,
  note      text,
  added_at  timestamptz not null default now()
);
insert into public.edu_teachers(email, note)
values ('ismailbaiomy@gmail.com', 'المعلم — المالك')
on conflict (email) do nothing;

-- ---------- profiles (one row per auth user) ----------
create table if not exists public.edu_profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        text not null default 'student' check (role in ('teacher','student')),
  full_name   text not null default '',
  phone       text,
  email       text,
  login_code  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists edu_profiles_login_code_uidx
  on public.edu_profiles (lower(login_code)) where login_code is not null;
create index if not exists edu_profiles_role_idx on public.edu_profiles(role);

-- keep role out of client hands
create or replace function public.edu_profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role
     and current_user not in ('postgres','service_role','supabase_admin') then
    new.role := old.role;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists edu_profiles_guard_trg on public.edu_profiles;
create trigger edu_profiles_guard_trg before update on public.edu_profiles
  for each row execute function public.edu_profiles_guard();

-- profile created automatically for every new auth user
create or replace function public.edu_on_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_name text;
begin
  select case when exists (select 1 from public.edu_teachers t where lower(t.email) = lower(new.email))
              then 'teacher' else 'student' end into v_role;
  v_name := coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(coalesce(new.email,''),'@',1));
  insert into public.edu_profiles(id, role, full_name, email, login_code)
  values (new.id, v_role, v_name, new.email, nullif(new.raw_user_meta_data->>'login_code',''))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists edu_new_user_trg on auth.users;
create trigger edu_new_user_trg after insert on auth.users
  for each row execute function public.edu_on_new_user();

-- backfill profiles for users that already exist
insert into public.edu_profiles(id, role, full_name, email)
select u.id,
       case when exists (select 1 from public.edu_teachers t where lower(t.email)=lower(u.email)) then 'teacher' else 'student' end,
       coalesce(nullif(u.raw_user_meta_data->>'full_name',''), split_part(coalesce(u.email,''),'@',1)),
       u.email
from auth.users u
on conflict (id) do nothing;

-- ---------- classes ----------
create table if not exists public.edu_classes (
  id                uuid primary key default gen_random_uuid(),
  teacher_id        uuid not null references public.edu_profiles(id) on delete cascade,
  name              text not null,
  grade             text,
  subject           text default 'English',
  group_name        text,
  join_code         text not null unique,
  is_open           boolean not null default true,
  chat_mode         text not null default 'all' check (chat_mode in ('all','teacher_only','off')),
  allow_student_mic boolean not null default false,
  notes             text,
  created_at        timestamptz not null default now()
);
create index if not exists edu_classes_teacher_idx on public.edu_classes(teacher_id);

-- ---------- class membership ----------
create table if not exists public.edu_class_students (
  class_id    uuid not null references public.edu_classes(id) on delete cascade,
  student_id  uuid not null references public.edu_profiles(id) on delete cascade,
  status      text not null default 'active' check (status in ('active','blocked','removed')),
  joined_at   timestamptz not null default now(),
  primary key (class_id, student_id)
);
create index if not exists edu_class_students_student_idx on public.edu_class_students(student_id);

-- ---------- lessons ----------
create table if not exists public.edu_lessons (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.edu_classes(id) on delete cascade,
  teacher_id   uuid not null references public.edu_profiles(id) on delete cascade,
  title        text not null,
  kind         text not null default 'live' check (kind in ('live','recorded')),
  starts_at    timestamptz,
  duration_min integer not null default 60 check (duration_min between 5 and 480),
  join_code    text not null unique,
  status       text not null default 'scheduled' check (status in ('scheduled','live','ended','canceled')),
  recording_url text,
  notes        text,
  created_at   timestamptz not null default now()
);
create index if not exists edu_lessons_class_idx on public.edu_lessons(class_id);
create index if not exists edu_lessons_teacher_idx on public.edu_lessons(teacher_id);

-- ---------- attendance ----------
create table if not exists public.edu_attendance (
  lesson_id  uuid not null references public.edu_lessons(id) on delete cascade,
  student_id uuid not null references public.edu_profiles(id) on delete cascade,
  joined_at  timestamptz,
  left_at    timestamptz,
  status     text not null default 'present' check (status in ('present','late','absent','excused')),
  note       text,
  updated_at timestamptz not null default now(),
  primary key (lesson_id, student_id)
);

-- ---------- audit trail ----------
create table if not exists public.edu_events (
  id         bigserial primary key,
  actor_id   uuid,
  actor_role text,
  action     text not null,
  meta       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists edu_events_created_idx on public.edu_events(created_at desc);

-- ============================================================
-- helper functions
-- ============================================================
create or replace function public.edu_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.edu_profiles where id = auth.uid();
$$;

create or replace function public.edu_teaches_class(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.edu_classes c where c.id = cid and c.teacher_id = auth.uid());
$$;

create or replace function public.edu_in_class(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.edu_class_students m
                 where m.class_id = cid and m.student_id = auth.uid() and m.status = 'active');
$$;

create or replace function public.edu_is_my_student(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.edu_class_students m
    join public.edu_classes c on c.id = m.class_id
    where m.student_id = pid and c.teacher_id = auth.uid()
  );
$$;

create or replace function public.edu_my_teacher_id(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.edu_class_students m
    join public.edu_classes c on c.id = m.class_id
    where c.teacher_id = pid and m.student_id = auth.uid() and m.status='active'
  );
$$;

-- random short code, guaranteed unique inside its table
create or replace function public.edu_gen_code(prefix text, len int) returns text
language plpgsql volatile as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  out_code text;
  i int;
begin
  loop
    out_code := prefix;
    for i in 1..len loop
      out_code := out_code || substr(alphabet, 1 + floor(random()*length(alphabet))::int, 1);
    end loop;
    return out_code;
  end loop;
end $$;

create or replace function public.edu_new_class_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare c text;
begin
  loop
    c := public.edu_gen_code('', 6);
    exit when not exists (select 1 from public.edu_classes where join_code = c);
  end loop;
  return c;
end $$;

create or replace function public.edu_new_lesson_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare c text;
begin
  loop
    c := public.edu_gen_code('L', 6);
    exit when not exists (select 1 from public.edu_lessons where join_code = c);
  end loop;
  return c;
end $$;

-- ============================================================
-- RPC: create a class (teacher)
-- ============================================================
create or replace function public.edu_create_class(
  p_name text, p_grade text default null, p_subject text default 'English',
  p_group text default null, p_notes text default null
) returns public.edu_classes
language plpgsql volatile security definer set search_path = public as $$
declare v_row public.edu_classes;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if public.edu_role() <> 'teacher' then raise exception 'not_teacher'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'name_required'; end if;
  insert into public.edu_classes(teacher_id, name, grade, subject, group_name, notes, join_code)
  values (auth.uid(), trim(p_name), p_grade, coalesce(p_subject,'English'), p_group, p_notes, public.edu_new_class_code())
  returning * into v_row;
  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'teacher', 'class_created', jsonb_build_object('class_id', v_row.id, 'name', v_row.name));
  return v_row;
end $$;

-- ============================================================
-- RPC: create a lesson (teacher)
-- ============================================================
create or replace function public.edu_create_lesson(
  p_class_id uuid, p_title text, p_kind text default 'live',
  p_starts_at timestamptz default null, p_duration_min int default 60,
  p_notes text default null
) returns public.edu_lessons
language plpgsql volatile security definer set search_path = public as $$
declare v_row public.edu_lessons;
begin
  if not public.edu_teaches_class(p_class_id) then raise exception 'not_your_class'; end if;
  if coalesce(trim(p_title),'') = '' then raise exception 'title_required'; end if;
  insert into public.edu_lessons(class_id, teacher_id, title, kind, starts_at, duration_min, join_code, notes)
  values (p_class_id, auth.uid(), trim(p_title), coalesce(p_kind,'live'), p_starts_at,
          coalesce(p_duration_min,60), public.edu_new_lesson_code(), p_notes)
  returning * into v_row;
  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'teacher', 'lesson_created',
          jsonb_build_object('lesson_id', v_row.id, 'class_id', p_class_id, 'title', v_row.title));
  return v_row;
end $$;

-- ============================================================
-- RPC: student joins a class with its code
-- ============================================================
create or replace function public.edu_join_class(p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_class public.edu_classes;
  v_teacher text;
  v_existing public.edu_class_students;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into v_class from public.edu_classes where upper(join_code) = upper(trim(p_code));
  if v_class.id is null then raise exception 'class_not_found'; end if;

  select full_name into v_teacher from public.edu_profiles where id = v_class.teacher_id;
  select * into v_existing from public.edu_class_students
    where class_id = v_class.id and student_id = auth.uid();

  if v_existing.student_id is not null then
    if v_existing.status = 'blocked' then raise exception 'blocked_from_class'; end if;
    if v_existing.status = 'removed' then
      update public.edu_class_students set status='active', joined_at=now()
        where class_id = v_class.id and student_id = auth.uid();
    end if;
    return jsonb_build_object('class_id', v_class.id, 'name', v_class.name,
                              'teacher_name', v_teacher, 'already_member', true);
  end if;

  if not v_class.is_open then raise exception 'class_closed'; end if;
  if public.edu_role() = 'teacher' then raise exception 'teachers_cannot_join'; end if;

  insert into public.edu_class_students(class_id, student_id)
  values (v_class.id, auth.uid());

  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'student', 'class_joined', jsonb_build_object('class_id', v_class.id));

  return jsonb_build_object('class_id', v_class.id, 'name', v_class.name,
                            'teacher_name', v_teacher, 'already_member', false);
end $$;

-- ============================================================
-- RPC: teacher adds students (bulk). Creates real auth accounts.
-- p_students = [{"name":"...","phone":"...","password":"optional"}]
-- returns [{"name","student_id","login_code","password","error"}]
-- ============================================================
create or replace function public.edu_add_students(p_class_id uuid, p_students jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public, auth, extensions as $$
declare
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_name text;
  v_phone text;
  v_pw text;
  v_code text;
  v_email text;
  v_id uuid;
  v_try int;
  alphabet text := 'abcdefghjkmnpqrstuvwxyz23456789';
  i int;
begin
  if not public.edu_teaches_class(p_class_id) then raise exception 'not_your_class'; end if;

  for v_item in select * from jsonb_array_elements(p_students) loop
    begin
      v_name := trim(coalesce(v_item->>'name',''));
      v_phone := nullif(trim(coalesce(v_item->>'phone','')), '');
      if v_name = '' then
        v_out := v_out || jsonb_build_object('name','', 'error','name_required');
        continue;
      end if;

      -- password: teacher supplied or generated
      v_pw := nullif(trim(coalesce(v_item->>'password','')), '');
      if v_pw is null then
        v_pw := '';
        for i in 1..8 loop
          v_pw := v_pw || substr(alphabet, 1 + floor(random()*length(alphabet))::int, 1);
        end loop;
      end if;

      -- unique login code
      v_try := 0;
      loop
        v_try := v_try + 1;
        v_code := public.edu_gen_code('S', 5);
        exit when not exists (select 1 from public.edu_profiles where lower(login_code) = lower(v_code));
        if v_try > 40 then raise exception 'code_generation_failed'; end if;
      end loop;

      v_email := lower(v_code) || '@students.ismail.local';
      v_id := gen_random_uuid();

      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data,
        confirmation_token, recovery_token, email_change, email_change_token_new,
        is_sso_user, is_anonymous
      ) values (
        '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
        v_email, crypt(v_pw, gen_salt('bf')),
        now(), now(), now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('full_name', v_name, 'login_code', v_code, 'created_by', auth.uid()::text),
        '', '', '', '', false, false
      );

      insert into auth.identities (id, user_id, provider_id, provider, identity_data,
                                   last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_id, v_id::text, 'email',
              jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
              now(), now(), now());

      update public.edu_profiles
         set full_name = v_name, phone = v_phone, login_code = v_code, email = v_email
       where id = v_id;

      insert into public.edu_class_students(class_id, student_id)
      values (p_class_id, v_id)
      on conflict (class_id, student_id) do update set status = 'active';

      v_out := v_out || jsonb_build_object(
        'name', v_name, 'student_id', v_id, 'login_code', v_code,
        'password', v_pw, 'email', v_email, 'phone', v_phone);
    exception when others then
      v_out := v_out || jsonb_build_object('name', coalesce(v_item->>'name',''), 'error', sqlerrm);
    end;
  end loop;

  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'teacher', 'students_added',
          jsonb_build_object('class_id', p_class_id, 'count', jsonb_array_length(v_out)));

  return v_out;
end $$;

-- ============================================================
-- RPC: reset one student's password (teacher)
-- ============================================================
create or replace function public.edu_reset_student_password(p_student_id uuid)
returns text
language plpgsql volatile security definer set search_path = public, auth, extensions as $$
declare
  v_pw text := '';
  alphabet text := 'abcdefghjkmnpqrstuvwxyz23456789';
  i int;
begin
  if not public.edu_is_my_student(p_student_id) then raise exception 'not_your_student'; end if;
  for i in 1..8 loop
    v_pw := v_pw || substr(alphabet, 1 + floor(random()*length(alphabet))::int, 1);
  end loop;
  update auth.users set encrypted_password = crypt(v_pw, gen_salt('bf')), updated_at = now()
   where id = p_student_id;
  insert into public.edu_events(actor_id, actor_role, action, meta)
  values (auth.uid(), 'teacher', 'student_password_reset', jsonb_build_object('student_id', p_student_id));
  return v_pw;
end $$;

-- ============================================================
-- RLS
-- ============================================================
alter table public.edu_profiles        enable row level security;
alter table public.edu_classes         enable row level security;
alter table public.edu_class_students  enable row level security;
alter table public.edu_lessons         enable row level security;
alter table public.edu_attendance      enable row level security;
alter table public.edu_events          enable row level security;
alter table public.edu_teachers        enable row level security;

-- profiles
drop policy if exists edu_profiles_self_select on public.edu_profiles;
create policy edu_profiles_self_select on public.edu_profiles for select to authenticated
  using (id = auth.uid() or public.edu_is_my_student(id) or public.edu_my_teacher_id(id));

drop policy if exists edu_profiles_self_update on public.edu_profiles;
create policy edu_profiles_self_update on public.edu_profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- classes
drop policy if exists edu_classes_teacher_all on public.edu_classes;
create policy edu_classes_teacher_all on public.edu_classes for all to authenticated
  using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

drop policy if exists edu_classes_member_select on public.edu_classes;
create policy edu_classes_member_select on public.edu_classes for select to authenticated
  using (public.edu_in_class(id));

-- class students
drop policy if exists edu_cs_teacher_all on public.edu_class_students;
create policy edu_cs_teacher_all on public.edu_class_students for all to authenticated
  using (public.edu_teaches_class(class_id)) with check (public.edu_teaches_class(class_id));

drop policy if exists edu_cs_student_select on public.edu_class_students;
create policy edu_cs_student_select on public.edu_class_students for select to authenticated
  using (student_id = auth.uid());

-- lessons
drop policy if exists edu_lessons_teacher_all on public.edu_lessons;
create policy edu_lessons_teacher_all on public.edu_lessons for all to authenticated
  using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

drop policy if exists edu_lessons_member_select on public.edu_lessons;
create policy edu_lessons_member_select on public.edu_lessons for select to authenticated
  using (public.edu_in_class(class_id));

-- attendance
drop policy if exists edu_att_teacher_all on public.edu_attendance;
create policy edu_att_teacher_all on public.edu_attendance for all to authenticated
  using (exists (select 1 from public.edu_lessons l where l.id = lesson_id and l.teacher_id = auth.uid()))
  with check (exists (select 1 from public.edu_lessons l where l.id = lesson_id and l.teacher_id = auth.uid()));

drop policy if exists edu_att_student_select on public.edu_attendance;
create policy edu_att_student_select on public.edu_attendance for select to authenticated
  using (student_id = auth.uid());

-- events
drop policy if exists edu_events_teacher_select on public.edu_events;
create policy edu_events_teacher_select on public.edu_events for select to authenticated
  using (public.edu_role() = 'teacher');

drop policy if exists edu_events_insert on public.edu_events;
create policy edu_events_insert on public.edu_events for insert to authenticated
  with check (actor_id = auth.uid());

-- teacher allowlist: nobody reads it from the client
drop policy if exists edu_teachers_none on public.edu_teachers;
create policy edu_teachers_none on public.edu_teachers for select to authenticated using (false);

-- ---------- grants ----------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.edu_profiles, public.edu_classes,
  public.edu_class_students, public.edu_lessons, public.edu_attendance, public.edu_events
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.edu_add_students(uuid, jsonb) from anon;
revoke execute on function public.edu_reset_student_password(uuid) from anon;

commit;
