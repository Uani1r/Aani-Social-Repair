-- مرحلة ما بعد ترحيل مصادر الأرصدة: صف أُنشئ بعد الترحيل بمصادر صريحة.
--
-- تُشغَّل بعد 20280107000000_aani_wallet_balance_sources.sql، ثم يُعاد تطبيق
-- الترحيل نفسه. يُثبت الاختبار بعدها أن إعادة التطبيق لم تُعد تصنيف هذا الصف
-- (free يبقى free، ولا ينتقل إلى legacy) ولا أضافت شيئاً إلى الرصيد.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values (
  '66666666-6666-6666-6666-666666666666',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'w_after_migration@test.local',
  '',
  now(),
  now(),
  now()
)
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('66666666-6666-6666-6666-666666666666', 'w_after_migration', false)
on conflict (id) do nothing;

insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('66666666-6666-6666-6666-666666666666', 50, 0, 10, 60)
on conflict (user_id) do update
  set free_balance = 50, legacy_balance = 0, paid_balance = 10, balance = 60;
