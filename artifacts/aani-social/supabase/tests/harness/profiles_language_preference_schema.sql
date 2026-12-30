-- بيئة اختبار ترحيل قيد profiles.language_preference.
-- تُبنى فقط الأجزاء التي يلمسها الترحيل والاختبار: public.profiles بأعمدة
-- التفضيلات كما في ترحيل 20261219000000_user_preferences.sql (بقيد ar/en).

create table if not exists public.profiles (
  id uuid primary key,
  username text,
  language_preference text not null default 'ar'
    constraint profiles_language_preference_check check (language_preference in ('ar', 'en')),
  notification_settings jsonb not null default '{"messages": true, "followers": true, "interactions": true, "stories": true}'::jsonb,
  appearance_preference text not null default 'dark' check (appearance_preference in ('dark', 'light', 'system')),
  hd_uploads boolean not null default true,
  data_saver boolean not null default false,
  constraint profiles_language_username_pair_test_check check (language_preference <> 'ckb' or username <> '')
);
