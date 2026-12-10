-- =====================================================================
-- صلاحية إدارة الإعلانات خادمياً: RBAC الافتراضي + سماح/رفض فعلي.
--
-- التشغيل (وظيفة aani-ads-admin-permission-sql في CI، PostgreSQL مؤقت):
--   harness/aani_admin_panel_schema.sql        (auth + profiles + RBAC)
--   -> 20271201000000_aani_admin_panel_rbac.sql
--   -> 20271201000001_aani_admin_panel_actions.sql  (سجل التدقيق)
--   -> 20280109000000_aani_ads_settings.sql        (جداول الإعلانات ودوالها)
--   -> 20280111000000_aani_ads_admin_permission.sql (موضع الإصلاح)
--   -> إعادة تطبيق ترحيل الإصلاح (idempotency)
--   -> هذا الملف
--
-- يثبت:
--   1. `admin.ads.manage` في صلاحيات النطاق الإداري الافتراضية وحدها.
--   2. النطاق المالي والرسمي والحساب العادي لا يملكونها، ولا صف تفويض لها.
--   3. الحساب الإداري يقرأ إعدادات الإعلانات ويعدّلها فعلياً من الخادم،
--      والتعديل يُسجَّل في سجل التدقيق.
--   4. الحساب المالي والرسمي والعادي يُرفضون خادمياً في القراءة والكتابة
--      (42501) بلا تعديل أي إعداد.
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر بيانات دائمة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- الحسابات: مالي، إداري، رسمي، عادي (لا صف دور له)
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a001', 'ads_fin@test.local'),
  ('a0000000-0000-4000-8000-00000000a002', 'ads_admin@test.local'),
  ('a0000000-0000-4000-8000-00000000a003', 'ads_official@test.local'),
  ('a0000000-0000-4000-8000-00000000a004', 'ads_normal@test.local')
on conflict (id) do nothing;

insert into public.profiles (id, username) values
  ('a0000000-0000-4000-8000-00000000a001', 'ads_fin'),
  ('a0000000-0000-4000-8000-00000000a002', 'ads_admin'),
  ('a0000000-0000-4000-8000-00000000a003', 'ads_official'),
  ('a0000000-0000-4000-8000-00000000a004', 'ads_normal')
on conflict (id) do nothing;

insert into public.aani_admin_accounts (user_id, capability, source_email) values
  ('a0000000-0000-4000-8000-00000000a001', 'financial', 'ads_fin@test.local'),
  ('a0000000-0000-4000-8000-00000000a002', 'admin', 'ads_admin@test.local'),
  ('a0000000-0000-4000-8000-00000000a003', 'official', 'ads_official@test.local')
on conflict (user_id) do update set capability = excluded.capability;

-- ---------------------------------------------------------------------
-- 1) الكتالوج الخادمي: الصلاحية للنطاق الإداري وحده
-- ---------------------------------------------------------------------
do $$
declare
  v_admin text[] := public._aani_admin_default_permissions('admin');
  v_financial text[] := public._aani_admin_default_permissions('financial');
  v_official text[] := public._aani_admin_default_permissions('official');
begin
  if not ('admin.ads.manage' = any (v_admin)) then
    raise exception 'FAIL: the admin defaults must carry admin.ads.manage, got %', v_admin;
  end if;
  if 'admin.ads.manage' = any (v_financial) then
    raise exception 'FAIL: the financial defaults must not carry ads management';
  end if;
  if 'admin.ads.manage' = any (v_official) then
    raise exception 'FAIL: the official defaults must not carry ads management';
  end if;
  if 'admin.ads.manage' = any (public._aani_admin_default_permissions('none')) then
    raise exception 'FAIL: no capability must mean no ads management';
  end if;

  -- بقية الصلاحيات لم تتغيّر: عشرة إدارية سابقة + المفتاح الجديد = 11،
  -- والمالية 5 والرسمية 3 بلا أي تغيير.
  if array_length(v_admin, 1) <> 11 then
    raise exception 'FAIL: the admin defaults must be the previous ten plus ads, got %', v_admin;
  end if;
  if array_length(v_financial, 1) <> 5 then
    raise exception 'FAIL: the financial defaults must stay five, got %', v_financial;
  end if;
  if array_length(v_official, 1) <> 3 then
    raise exception 'FAIL: the official defaults must stay three, got %', v_official;
  end if;
  if not ('admin.users.manage' = any (v_admin))
     or not ('admin.system.diagnostics' = any (v_admin))
     or not ('admin.audit.read' = any (v_admin)) then
    raise exception 'FAIL: the previous admin permissions must stay untouched';
  end if;
  if not ('core.official.posts.create' = any (v_official)) then
    raise exception 'FAIL: the official publishing permission must stay untouched';
  end if;

  -- لا صف تفويض جديد: الصلاحية افتراضية للإداري، لا منحة فردية.
  if exists (
    select 1 from public.aani_admin_permissions p where p.permission = 'admin.ads.manage'
  ) then
    raise exception 'FAIL: the fix must not insert a delegated ads permission row';
  end if;

  raise notice 'PASS: admin.ads.manage is an admin default only, with the other defaults untouched';
end $$;

-- ---------------------------------------------------------------------
-- 2) الحساب الإداري: صلاحية فعلية + قراءة وتعديل مسموحان + تدقيق
-- ---------------------------------------------------------------------
do $$
declare
  v_settings jsonb;
  v_updated jsonb;
  v_actor jsonb;
begin
  perform set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-00000000a002', true);

  if not public.aani_admin_has_permission('admin.ads.manage') then
    raise exception 'FAIL: the admin account must hold admin.ads.manage';
  end if;

  v_actor := public.aani_admin_actor();
  if (v_actor ->> 'capability') is distinct from 'admin' then
    raise exception 'FAIL: the admin actor capability changed: %', v_actor;
  end if;
  if not (v_actor -> 'permissions') @> '["admin.ads.manage"]'::jsonb then
    raise exception 'FAIL: the actor must list the ads permission: %', v_actor;
  end if;

  -- القراءة مسموحة.
  v_settings := public.aani_admin_ads_settings();
  if (v_settings ->> 'ok')::boolean is not true then
    raise exception 'FAIL: the admin account must read the ads settings: %', v_settings;
  end if;
  if jsonb_typeof(v_settings -> 'placements') is distinct from 'object' then
    raise exception 'FAIL: the settings must carry the placements: %', v_settings;
  end if;

  -- التعديل مسموح ويُطبَّق فعلاً.
  v_updated := public.aani_admin_ads_update_settings(
    true,
    jsonb_build_array(
      jsonb_build_object(
        'placement', 'home_feed', 'enabled', true,
        'max_ads_per_user_per_day', 2, 'insert_after_items', 4, 'min_interval_items', 3
      ),
      jsonb_build_object(
        'placement', 'reels', 'enabled', true,
        'max_ads_per_user_per_day', 2, 'insert_after_items', 4, 'min_interval_items', 3
      ),
      jsonb_build_object(
        'placement', 'stories', 'enabled', true,
        'max_ads_per_user_per_day', 1, 'insert_after_items', 5, 'min_interval_items', 4
      )
    )
  );
  if (v_updated ->> 'ok')::boolean is not true
     or (v_updated ->> 'global_enabled')::boolean is not true then
    raise exception 'FAIL: the admin update must be applied: %', v_updated;
  end if;

  if not exists (
    select 1 from public.aani_ads_settings s where s.id = 1 and s.global_enabled
  ) then
    raise exception 'FAIL: the global switch was not persisted';
  end if;
  if not exists (
    select 1 from public.aani_ads_placements p
    where p.placement = 'stories'
      and p.enabled
      and p.max_ads_per_user_per_day = 1
      and p.insert_after_items = 5
      and p.min_interval_items = 4
  ) then
    raise exception 'FAIL: the stories placement was not persisted from the admin update';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'ads.settings.update'
      and a.actor_user_id = 'a0000000-0000-4000-8000-00000000a002'
      and a.result = 'ok'
  ) then
    raise exception 'FAIL: the ads settings update must be audited with its actor';
  end if;

  raise notice 'PASS: the admin account reads, updates, persists and is audited';
end $$;

-- ---------------------------------------------------------------------
-- 3) الرفض الخادمي: مالي، رسمي، وعادي — قراءة وكتابة
-- ---------------------------------------------------------------------
do $$
declare
  v_refused boolean;
  v_global boolean;
  v_actor jsonb;
  v_uid uuid;
begin
  select s.global_enabled into v_global from public.aani_ads_settings s where s.id = 1;

  foreach v_uid in array array[
    'a0000000-0000-4000-8000-00000000a001'::uuid,
    'a0000000-0000-4000-8000-00000000a003'::uuid,
    'a0000000-0000-4000-8000-00000000a004'::uuid
  ] loop
    perform set_config('request.jwt.claim.sub', v_uid::text, true);

    if public.aani_admin_has_permission('admin.ads.manage') then
      raise exception 'FAIL: % must not hold admin.ads.manage', v_uid;
    end if;

    v_actor := public.aani_admin_actor();
    if v_actor -> 'permissions' @> '["admin.ads.manage"]'::jsonb then
      raise exception 'FAIL: % must not see the ads permission: %', v_uid, v_actor;
    end if;

    -- القراءة مرفوضة.
    v_refused := false;
    begin
      perform public.aani_admin_ads_settings();
      raise exception 'FAIL: % read the ads settings', v_uid;
    exception when sqlstate '42501' then
      v_refused := true;
    end;
    if not v_refused then
      raise exception 'FAIL: the ads settings read was not refused for %', v_uid;
    end if;

    -- الكتابة مرفوضة.
    v_refused := false;
    begin
      perform public.aani_admin_ads_update_settings(
        false, '[]'::jsonb
      );
      raise exception 'FAIL: % updated the ads settings', v_uid;
    exception when sqlstate '42501' then
      v_refused := true;
    end;
    if not v_refused then
      raise exception 'FAIL: the ads settings update was not refused for %', v_uid;
    end if;
  end loop;

  -- لا شيء تغيّر من محاولات الرفض.
  if (select s.global_enabled from public.aani_ads_settings s where s.id = 1) is distinct from v_global then
    raise exception 'FAIL: a refused update changed the global switch';
  end if;
  if (select p.enabled from public.aani_ads_placements p where p.placement = 'stories') is not true then
    raise exception 'FAIL: a refused update changed the placement settings';
  end if;

  raise notice 'PASS: financial, official and normal accounts are refused with no settings change';
end $$;

-- ---------------------------------------------------------------------
-- 4) بعد كل الرفض: الإداري وحده ما زال قادراً (لا تراجع للصلاحية)
-- ---------------------------------------------------------------------
do $$
begin
  perform set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-00000000a002', true);
  if not public.aani_admin_has_permission('admin.ads.manage') then
    raise exception 'FAIL: the admin permission disappeared after the refusals';
  end if;
  if (public.aani_admin_ads_settings() ->> 'ok')::boolean is not true then
    raise exception 'FAIL: the admin read stopped working';
  end if;
  raise notice 'PASS: only the admin account keeps the ads permission after the refusals';
end $$;

rollback;
