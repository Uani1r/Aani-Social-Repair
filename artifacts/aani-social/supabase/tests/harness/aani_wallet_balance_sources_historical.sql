-- مرحلة ما قبل ترحيل مصادر الأرصدة: حساب تاريخي برصيد واحد غير مُصنَّف.
--
-- تُشغَّل بعد ترحيل الهدايا (حيث user_wallets تحمل balance فقط) وقبل ترحيل
-- 20280107000000_aani_wallet_balance_sources.sql، لإثبات نقل الرصيد التاريخي
-- إلى legacy_balance بلا تصفير وبلا خصم وبلا تصنيف free/paid بالتخمين.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values (
  '44444444-4444-4444-4444-444444444444',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'w_historical@test.local',
  '',
  now(),
  now(),
  now()
)
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('44444444-4444-4444-4444-444444444444', 'w_historical', false)
on conflict (id) do nothing;

insert into public.user_wallets (user_id, balance) values
  ('44444444-4444-4444-4444-444444444444', 70)
on conflict (user_id) do update set balance = 70;
