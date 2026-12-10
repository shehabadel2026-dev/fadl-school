-- ============================================================================
-- منظومة متابعة وحل مشاكل الاستمارة الإلكترونية والبريد المدرسي الموحد
-- ملف إعداد قاعدة البيانات وسياسات الأمان لـ Supabase (PostgreSQL)
-- التعليمات: انسخ هذا الملف بالكامل والصقه في SQL Editor داخل Supabase ثم اضغط Run
-- ============================================================================

-- 1) تفعيل الإضافات اللازمة
create extension if not exists pgcrypto;

-- 2) جدول إعدادات وهوية المدرسة (سجل واحد id = 1 يظهر تلقائياً في بوابة الطالب)
create table if not exists public.school_settings (
  id integer primary key default 1 check (id = 1),
  school_name text not null default 'منظومة متابعة الاستمارة الإلكترونية والبريد الموحد',
  education_admin text not null default 'إدارة الدعم الفني والتحول الرقمي',
  right_logo_url text,
  left_logo_url text,
  updated_at timestamptz not null default now()
);

insert into public.school_settings (id) values (1) on conflict (id) do nothing;

-- 3) جدول الشكاوى الرئيسي
create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  ticket_code text unique not null,
  student_name text not null,
  national_id text not null check (national_id ~ '^[0-9]{14}$'),
  student_code text not null,
  grade text not null,
  section text not null check (section in ('عربي', 'لغات')),
  track text check (track is null or track in ('أدبي', 'علمي علوم', 'علمي رياضة')),
  second_language text not null check (second_language in ('ألماني', 'فرنسي')),
  current_address text,
  police_station text,
  guardian_job text,
  whatsapp text not null,
  service_type text not null check (service_type in ('الاستمارة الإلكترونية', 'البريد المدرسي الموحد')),
  issue_type text not null,
  issue_description text not null,
  id_card_path text not null,
  photo_4x6_path text,
  error_screenshot_path text,
  status text not null default 'مفتوحة' check (status in ('مفتوحة', 'قيد المتابعة', 'تم الحل')),
  resolution text not null default '',
  assigned_to text not null default '',
  source text not null default 'بوابة الطالب',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- تحديث الأعمدة لتصبح اختيارية على مستوى القاعدة في حال تم تشغيل النسخة السابقة مسبقاً
alter table public.complaints alter column current_address drop not null;
alter table public.complaints alter column police_station drop not null;
alter table public.complaints alter column guardian_job drop not null;

-- فهارس لتسريع البحث والفلترة
create index if not exists idx_complaints_national_id on public.complaints (national_id);
create index if not exists idx_complaints_ticket_code on public.complaints (ticket_code);
create index if not exists idx_complaints_status on public.complaints (status);
create index if not exists idx_complaints_grade_section on public.complaints (grade, section);
create index if not exists idx_complaints_created_at on public.complaints (created_at desc);

-- 4) جدول اختياري لكشوف الطلاب المستوردة من Excel
create table if not exists public.students_directory (
  id uuid primary key default gen_random_uuid(),
  student_name text not null,
  national_id text unique not null,
  student_code text,
  grade text,
  section text,
  track text,
  second_language text,
  whatsapp text,
  created_at timestamptz not null default now()
);

-- 5) Trigger لتحديث وقت التعديل ووقت الحل تلقائياً
create or replace function public.handle_complaint_timestamps()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.status = 'تم الحل' and (old.status is distinct from 'تم الحل' or new.resolved_at is null) then
    new.resolved_at := now();
  elsif new.status <> 'تم الحل' then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_complaints_timestamps on public.complaints;
create trigger trg_complaints_timestamps
before update on public.complaints
for each row execute function public.handle_complaint_timestamps();

-- 6) تفعيل المزامنة اللحظية (Realtime)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'complaints'
  ) then
    alter publication supabase_realtime add table public.complaints;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'school_settings'
  ) then
    alter publication supabase_realtime add table public.school_settings;
  end if;
end $$;

-- 7) سياسات حماية الصفوف (Row Level Security)
alter table public.school_settings enable row level security;
alter table public.complaints enable row level security;
alter table public.students_directory enable row level security;

-- هوية المدرسة: مقروءة للجميع (بوابة الطالب) ومعدّلة للمسؤولين فقط
drop policy if exists "Public can read school settings" on public.school_settings;
create policy "Public can read school settings"
on public.school_settings
for select
to anon, authenticated
using (true);

drop policy if exists "Admins can update school settings" on public.school_settings;
create policy "Admins can update school settings"
on public.school_settings
for all
to authenticated
using (true)
with check (true);

-- الشكاوى: الطالب يرسل فقط، المسؤولون لهم كامل الصلاحيات
drop policy if exists "Students can insert complaints" on public.complaints;
create policy "Students can insert complaints"
on public.complaints
for insert
to anon
with check (
  status = 'مفتوحة'
  and source = 'بوابة الطالب'
  and resolution = ''
);

drop policy if exists "Admins full access complaints" on public.complaints;
create policy "Admins full access complaints"
on public.complaints
for all
to authenticated
using (true)
with check (true);

drop policy if exists "Admins full access students_directory" on public.students_directory;
create policy "Admins full access students_directory"
on public.students_directory
for all
to authenticated
using (true)
with check (true);

-- 8) دالة آمنة للتحقق من عدم وجود شكوى مفتوحة مكررة لنفس الطالب ونفس الخدمة
create or replace function public.check_open_duplicate(
  p_national_id text,
  p_service_type text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_code text;
begin
  select ticket_code
  into v_existing_code
  from public.complaints
  where national_id = p_national_id
    and service_type = p_service_type
    and status in ('مفتوحة', 'قيد المتابعة')
  order by created_at desc
  limit 1;

  return v_existing_code;
end;
$$;

grant execute on function public.check_open_duplicate(text, text) to anon, authenticated;

-- 9) دالة آمنة لاستعلام الطالب عن حالة شكواه
create or replace function public.lookup_student_ticket(p_query text)
returns table (
  ticket_code text,
  student_name text,
  grade text,
  section text,
  service_type text,
  issue_type text,
  status text,
  resolution text,
  created_at timestamptz,
  resolved_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text := upper(trim(coalesce(p_query, '')));
begin
  if length(v_clean) < 4 then
    return;
  end if;

  return query
  select
    c.ticket_code,
    c.student_name,
    c.grade,
    c.section,
    c.service_type,
    c.issue_type,
    c.status,
    c.resolution,
    c.created_at,
    c.resolved_at
  from public.complaints c
  where upper(c.ticket_code) = v_clean
     or c.national_id = trim(coalesce(p_query, ''))
  order by c.created_at desc
  limit 5;
end;
$$;

grant execute on function public.lookup_student_ticket(text) to anon, authenticated;

-- 10) مجلد التخزين المحمي (Private) لمستندات الطلاب (البطاقة و4×6 ورسائل الخطأ)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-documents',
  'student-documents',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Students upload own documents" on storage.objects;
create policy "Students upload own documents"
on storage.objects
for insert
to anon, authenticated
with check (bucket_id = 'student-documents');

drop policy if exists "Admins read documents" on storage.objects;
create policy "Admins read documents"
on storage.objects
for select
to authenticated
using (bucket_id = 'student-documents');

drop policy if exists "Admins delete documents" on storage.objects;
create policy "Admins delete documents"
on storage.objects
for delete
to authenticated
using (bucket_id = 'student-documents');

-- 11) مجلد التخزين العام (Public) لشعارات المدرسة فقط (ليظهر فوراً في بوابة الطالب)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'school-branding',
  'school-branding',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
)
on conflict (id) do update
set public = true,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];

drop policy if exists "Public read school branding" on storage.objects;
create policy "Public read school branding"
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'school-branding');

drop policy if exists "Admins manage school branding" on storage.objects;
create policy "Admins manage school branding"
on storage.objects
for all
to authenticated
using (bucket_id = 'school-branding')
with check (bucket_id = 'school-branding');
