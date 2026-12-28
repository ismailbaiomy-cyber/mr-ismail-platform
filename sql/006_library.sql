-- 006_library.sql — مكتبة ملفات الفصل (Supabase Storage + edu_materials)
create table if not exists public.edu_materials (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.edu_classes(id) on delete cascade,
  lesson_id uuid references public.edu_lessons(id) on delete set null,
  title text not null,
  path text not null,
  mime text,
  size_bytes bigint,
  uploaded_by uuid references public.edu_profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists edu_materials_class_idx on public.edu_materials(class_id, created_at desc);
alter table public.edu_materials enable row level security;
drop policy if exists edu_mat_teacher_all on public.edu_materials;
create policy edu_mat_teacher_all on public.edu_materials
  using (public.edu_teaches_class(class_id) and public.edu_role() = 'teacher')
  with check (public.edu_teaches_class(class_id) and public.edu_role() = 'teacher');
drop policy if exists edu_mat_member_select on public.edu_materials;
create policy edu_mat_member_select on public.edu_materials for select
  using (public.edu_in_class(class_id));

insert into storage.buckets (id, name, public, file_size_limit)
values ('edu-files','edu-files',false, 52428800)
on conflict (id) do nothing;

drop policy if exists edu_files_read on storage.objects;
create policy edu_files_read on storage.objects for select
  using (bucket_id = 'edu-files' and public.edu_in_class((split_part(name,'/',1))::uuid));

drop policy if exists edu_files_write on storage.objects;
create policy edu_files_write on storage.objects for insert
  with check (bucket_id = 'edu-files' and public.edu_teaches_class((split_part(name,'/',1))::uuid) and public.edu_role() = 'teacher');

drop policy if exists edu_files_delete on storage.objects;
create policy edu_files_delete on storage.objects for delete
  using (bucket_id = 'edu-files' and public.edu_teaches_class((split_part(name,'/',1))::uuid) and public.edu_role() = 'teacher');

-- teachers must be able to read their own files too (edu_in_class covers students only)
drop policy if exists edu_files_read on storage.objects;
create policy edu_files_read on storage.objects for select
  using (bucket_id = 'edu-files' and (
    public.edu_in_class((split_part(name,'/',1))::uuid)
    or public.edu_teaches_class((split_part(name,'/',1))::uuid)
  ));
