-- =====================================================================
-- بيئة اختبار مصغّرة لترحيل نقاط شعبية الهدايا (Postgres مؤقت في CI).
--
-- تُشغَّل بعد بيئة الهدايا (gifts_test_harness.sql) وترحيلات Qi والهدايا
-- ومصادر الأرصدة، وقبل ترحيل 20280113000000_aani_gifts_popularity_points.sql.
-- تضبط صور الهدايا الخمس وحالة تفعيل واحدة، ومستخدمَين ومحفظة، لتُثبت أن
-- الترحيل لا يلمس إلا popularity_points وأن الإرسال يحفظ النقاط الجديدة.
-- =====================================================================
update public.gifts
set image_url = 'gift-fixture/' || name || '.png'
where name in ('وردة', 'قلب', 'تاج', 'جوهرة', 'تاج ذهبي');

-- حالة تفعيل مختلفة عن الافتراضي: لا يُغيّرها الترحيل.
update public.gifts
set is_active = false
where name = 'تاج';

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pop_sender@test.local', '', now(), now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pop_recipient@test.local', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'pop_sender', false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'pop_recipient', false)
on conflict (id) do nothing;

-- محفظة المرسل: 500 من المجاني وحده (الإجمالي = مجموع المصادر).
insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 500, 0, 0, 500)
on conflict (user_id) do update
  set free_balance = 500, legacy_balance = 0, paid_balance = 0, balance = 500;
