-- 002_fix_pgcrypto_path.sql : pgcrypto lives in the extensions schema on Supabase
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

      v_pw := nullif(trim(coalesce(v_item->>'password','')), '');
      if v_pw is null then
        v_pw := '';
        for i in 1..8 loop
          v_pw := v_pw || substr(alphabet, 1 + floor(random()*length(alphabet))::int, 1);
        end loop;
      end if;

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
