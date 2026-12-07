-- يتحقق من طبقة مشتريات Qi على قاعدة CI مؤقتة (لا Supabase حقيقي).
-- المخطط المصغّر يحمل profiles وuser_wallets وgift_transactions وsandbox.top_ups،
-- والترحيل طُبّق مرتين قبل هذا الملف. يثبت:
--   * الكتالوج لا يُبذر بسعر، ويبقى معطلاً افتراضياً.
--   * إنشاء الطلب وحده لا يمنح عملات، ولا يحدد العميل المبلغ أو العملات.
--   * التأكيد خادمي فقط: مبلغ مختلف أو مستخدم آخر يُرفض، وتكرار الإشعار لا
--     يمنح مرتين، والفشل والاسترداد يتغيّران خادمياً فقط.
--   * شراء التوثيق لا يخصم عملات ولا يمنح شارة التوثيق (profiles.is_verified).
--   * Sandbox والهدايا والمحفظة القائمة: القراءة/الإضافة فقط عند التأكيد،
--     ولا مساس بجداول Sandbox أو الهدايا.
--   * مصادر الأرصدة (بعد 20280107000000): التأكيد يضيف إلى paid_balance وحده،
--     والاسترداد يعكس من paid فقط ولا يمسّ free/legacy ولا يجعل paid سالباً،
--     وعند نقص المدفوع يتوقف ويُسجَّل للمراجعة الإدارية بلا عكس جزئي.

begin;

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.aani_qi_catalog_items') is null
     or to_regclass('public.aani_qi_purchase_orders') is null
     or to_regclass('public.aani_qi_payment_events') is null
     or to_regclass('public.aani_qi_refunds') is null
     or to_regclass('public.aani_service_entitlements') is null then
    raise exception 'جداول مشتريات Qi ناقصة بعد التطبيق';
  end if;

  if not coalesce((select relrowsecurity from pg_class where oid = 'public.aani_qi_purchase_orders'::regclass), false) then
    raise exception 'RLS غير مفعّل على الطلبات';
  end if;

  if (select count(*) from public.aani_qi_catalog_items) <> 0 then
    raise exception 'الترحيل يجب ألّا يبذر أي سعر أو باقة';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'aani_qi_purchase_orders'
      and column_name = 'payment_method'
      and column_default like '%qi_mastercard_rafidain%'
  ) then
    raise exception 'وسيلة الدفع الافتراضية ليست Qi Mastercard';
  end if;

  if has_function_privilege('authenticated', 'public.aani_qi_confirm_payment(uuid, text, integer, text, uuid)', 'EXECUTE') then
    raise exception 'المستخدم لا يجوز أن يؤكد الدفع بنفسه';
  end if;
  if has_function_privilege('authenticated', 'public.aani_qi_mark_payment_failed(uuid, text, text)', 'EXECUTE') then
    raise exception 'المستخدم لا يجوز أن يسجل الفشل بنفسه';
  end if;
  if has_function_privilege('authenticated', 'public.aani_qi_refund_payment(uuid, text, text, integer)', 'EXECUTE') then
    raise exception 'المستخدم لا يجوز أن يسجل الاسترداد بنفسه';
  end if;
  if not has_function_privilege('service_role', 'public.aani_qi_confirm_payment(uuid, text, integer, text, uuid)', 'EXECUTE') then
    raise exception 'الخادم الموثوق وحده يجب أن يؤكد الدفع';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_qi_create_purchase_order(text, text, uuid)', 'EXECUTE') then
    raise exception 'المستخدم يجب أن ينشئ طلبه';
  end if;

  if has_table_privilege('authenticated', 'public.aani_qi_purchase_orders', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_qi_purchase_orders', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_qi_purchase_orders', 'DELETE') then
    raise exception 'المستخدم لا يكتب في الطلبات مباشرة';
  end if;
  if has_table_privilege('anon', 'public.aani_qi_purchase_orders', 'SELECT') then
    raise exception 'anon لا يقرأ الطلبات';
  end if;

  if pg_get_functiondef('public.aani_qi_confirm_payment(uuid, text, integer, text, uuid)'::regprocedure) like '%is_verified%' then
    raise exception 'تأكيد الدفع يجب ألّا يكتب is_verified';
  end if;
  if pg_get_functiondef('public.aani_qi_confirm_payment(uuid, text, integer, text, uuid)'::regprocedure) like '%sandbox.%'
     or pg_get_functiondef('public.aani_qi_refund_payment(uuid, text, text, integer)'::regprocedure) like '%sandbox.%' then
    raise exception 'طبقة Qi يجب ألّا تلمس Sandbox';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2) تجهيز الكتالوج والحسابات (كما يفعل المشغّل الموثوق)
-- ---------------------------------------------------------------------
insert into public.profiles (id, is_verified) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false);

insert into public.aani_qi_catalog_items (code, kind, title_ar, coin_amount, price_iqd, active)
values ('q1', 'coin_pack', 'باقة 500', 500, 25000, true);

insert into public.aani_qi_catalog_items (code, kind, title_ar, price_iqd, service_code, active)
values ('v1', 'service', 'طلب التوثيق', 25000, 'verification_request', true);

-- صفوف قائمة للمقارنة قبل/بعد: يجب ألّا تتغيّر.
insert into sandbox.top_ups (user_id, amount, status)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 5000, 'pending');
insert into public.gifts (name, price) values ('وردة', 5);

-- ---------------------------------------------------------------------
-- 3) إنشاء الطلب وحده لا يمنح عملات، ولا يستقبل مبلغاً من العميل
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);

select public.aani_qi_create_purchase_order(
  'coin_pack', 'q1', '10000000-0000-4000-8000-000000000001'
);

select public.aani_qi_create_purchase_order(
  'coin_pack', 'q1', '10000000-0000-4000-8000-000000000002'
);

select public.aani_qi_create_purchase_order(
  'coin_pack', 'q1', '10000000-0000-4000-8000-000000000003'
);

select public.aani_qi_create_purchase_order(
  'service', 'v1', '10000000-0000-4000-8000-000000000004'
);

select public.aani_qi_create_purchase_order(
  'coin_pack', 'q1', '10000000-0000-4000-8000-000000000005'
);

-- الفحوص هنا بدور المالك: الجداول الحساسة (الأحداث) ليست مقروءة للمستخدم.
reset role;

do $$
begin
  if (select count(*) from public.aani_qi_purchase_orders) <> 5 then
    raise exception 'يجب إنشاء طلب مستقل لكل عملية';
  end if;
  if exists (select 1 from public.user_wallets) then
    raise exception 'إنشاء الطلب وحده لا يضيف أي عملات';
  end if;
  if (select count(*) from public.aani_qi_payment_events) <> 0 then
    raise exception 'لا حدث دفع قبل التأكيد الخادمي';
  end if;
  if (select price_iqd from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001') <> 25000
     or (select coin_amount from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001') <> 500 then
    raise exception 'المبلغ والعملات يجب أن يُنسخا من الكتالوج';
  end if;
end;
$$;

-- إعادة نفس المفتاح لا تُنشئ طلباً ثانياً، وتعيد الطلب نفسه.
select public.aani_qi_create_purchase_order(
  'coin_pack', 'q1', '10000000-0000-4000-8000-000000000001'
);
do $$
declare
  v_first jsonb;
  v_again jsonb;
begin
  v_first := public.aani_qi_create_purchase_order(
    'coin_pack', 'q1', '10000000-0000-4000-8000-000000000001'
  );
  v_again := public.aani_qi_create_purchase_order(
    'coin_pack', 'q1', '10000000-0000-4000-8000-000000000001'
  );
  if (v_again ->> 'duplicate')::boolean is not true then
    raise exception 'إعادة المحاولة يجب أن تعيد الطلب نفسه: %', v_again;
  end if;
  if (v_first ->> 'order_id') <> (v_again ->> 'order_id') then
    raise exception 'إعادة المحاولة يجب ألّا تُنشئ طلباً ثانياً';
  end if;
end;
$$;
do $$
begin
  if (select count(*) from public.aani_qi_purchase_orders) <> 5 then
    raise exception 'تكرار مفتاح العملية يجب ألّا يُنشئ طلباً جديداً';
  end if;
  if (select count(*) from public.aani_qi_purchase_orders where user_id <> 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 0 then
    raise exception 'الطلب يجب أن يبقى لصاحبه';
  end if;
end;
$$;

-- إنشاء طلب مرتبط بمستخدم آخر لا يمكن: كل الطلبات المنشأة تخص صاحب الجلسة.

-- عضو آخر لا يرى طلبات غيره (RLS).
set local role authenticated;
select set_config('aani.test_uid', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$
begin
  if (select count(*) from public.aani_qi_purchase_orders) <> 0 then
    raise exception 'RLS يجب أن يخفي طلبات المستخدمين الآخرين';
  end if;
end;
$$;
do $$
begin
  begin
    insert into public.aani_qi_purchase_orders (user_id, kind, item_code, title_ar, price_iqd, idempotency_key)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'coin_pack', 'q1', 'باقة', 1,
            'ffffffff-ffff-4fff-8fff-ffffffffffff');
    raise exception 'المستخدم لا يجوز أن يُدخل طلباً مباشرة';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- ---------------------------------------------------------------------
-- 4) التأكيد: مبلغ مختلف أو مستخدم آخر يُرفض ولا يمنح
-- ---------------------------------------------------------------------
do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001');
  v_rejected boolean := false;
begin
  begin
    perform public.aani_qi_confirm_payment(v_order, 'qi-ref-1', 1, 'evt-amount', null);
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'المبلغ المختلف عن مبلغ الطلب يجب أن يُرفض';
  end if;
  if exists (select 1 from public.aani_qi_payment_events) then
    raise exception 'لا حدث ولا منح بعد رفض المبلغ';
  end if;
  if exists (select 1 from public.user_wallets) then
    raise exception 'لا عملات بعد رفض المبلغ';
  end if;
end;
$$;

do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001');
  v_rejected boolean := false;
begin
  begin
    perform public.aani_qi_confirm_payment(v_order, 'qi-ref-1', 25000, 'evt-user', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'إشعار لمستخدم آخر يجب أن يُرفض';
  end if;
  if exists (select 1 from public.user_wallets) then
    raise exception 'لا عملات لإشعار مستخدم آخر';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 5) التأكيد الصحيح مرة واحدة، وتكرار الإشعار لا يمنح ثانياً
-- ---------------------------------------------------------------------
do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001');
  v_result jsonb;
begin
  v_result := public.aani_qi_confirm_payment(v_order, 'qi-ref-1', 25000, 'evt-paid-1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  if (v_result ->> 'credited')::boolean is not true then
    raise exception 'التأكيد الصحيح يجب أن يمنح مرة واحدة: %', v_result;
  end if;
  if (select balance from public.user_wallets where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 500 then
    raise exception 'رصيد المحفظة بعد التأكيد ليس 500';
  end if;
  if (select status from public.aani_qi_purchase_orders where id = v_order) <> 'paid' then
    raise exception 'الطلب يجب أن يصبح مدفوعاً';
  end if;
end;
$$;

do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001');
  v_same jsonb;
  v_other jsonb;
begin
  v_same := public.aani_qi_confirm_payment(v_order, 'qi-ref-1', 25000, 'evt-paid-1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  if (v_same ->> 'duplicate')::boolean is not true
     or (v_same ->> 'credited')::boolean is not false then
    raise exception 'تكرار الإشعار نفسه يجب ألّا يمنح: %', v_same;
  end if;

  v_other := public.aani_qi_confirm_payment(v_order, 'qi-ref-1', 25000, 'evt-paid-2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  if (v_other ->> 'credited')::boolean is not false then
    raise exception 'الطلب المدفوع لا يُمنح مرة أخرى: %', v_other;
  end if;

  if (select balance from public.user_wallets where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 500 then
    raise exception 'تكرار Webhook يجب ألّا يضيف عملات';
  end if;
  if (select count(*) from public.aani_qi_payment_events where result = 'credited') <> 1 then
    raise exception 'حدث منح واحد فقط مسموح';
  end if;

  begin
    insert into public.aani_qi_payment_events (provider_event_id, order_id, event_type, signature_verified, transaction_verified, result)
    values ('evt-paid-1', v_order, 'payment.succeeded', true, true, 'credited');
    raise exception 'مفتاح الحدث يجب أن يكون فريداً';
  exception when unique_violation then null;
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- 6) الفشل: لا منح، والطلب الفاشل لا يُؤكد بعد ذلك
-- ---------------------------------------------------------------------
do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000002');
  v_rejected boolean := false;
begin
  perform public.aani_qi_mark_payment_failed(v_order, 'evt-failed-1', 'declined');
  if (select status from public.aani_qi_purchase_orders where id = v_order) <> 'failed' then
    raise exception 'الطلب يجب أن يُسجَّل فاشلاً';
  end if;
  if (select balance from public.user_wallets where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 500 then
    raise exception 'الدفع الفاشل لا يمنح عملات';
  end if;

  begin
    perform public.aani_qi_confirm_payment(v_order, 'qi-ref-2', 25000, 'evt-after-fail', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'الطلب الفاشل لا يُؤكد';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 7) الإلغاء: صاحبه فقط، وبقاء الحالة pending
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('aani.test_uid', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);
do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000003');
  v_rejected boolean := false;
begin
  begin
    perform public.aani_qi_cancel_purchase_order(v_order);
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'مستخدم آخر لا يلغي طلب غيره';
  end if;
end;
$$;
select set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select public.aani_qi_cancel_purchase_order(
  (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000003')
);
reset role;
do $$
begin
  if (select status from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000003') <> 'cancelled' then
    raise exception 'الطلب يجب أن يُلغى قبل الدفع';
  end if;
  if (select count(*) from public.user_wallets) <> 1 then
    raise exception 'الإلغاء لا يلمس المحفظة';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 8) شراء التوثيق: لا خصم عملات، ولا شارة توثيق
-- ---------------------------------------------------------------------
do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000004');
  v_result jsonb;
begin
  v_result := public.aani_qi_confirm_payment(v_order, 'qi-ref-3', 25000, 'evt-service-1', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  if (v_result ->> 'credited')::boolean is not false then
    raise exception 'شراء الخدمة لا يمنح عملات: %', v_result;
  end if;
  if (select balance from public.user_wallets where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 500 then
    raise exception 'شراء التوثيق لا يخصم عملات';
  end if;
  if (select count(*) from public.aani_service_entitlements where order_id = v_order and status = 'active') <> 1 then
    raise exception 'استحقاق الخدمة يجب أن يُسجَّل مرة واحدة';
  end if;
  if (select is_verified from public.profiles where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then
    raise exception 'الدفع لا يمنح شارة التوثيق';
  end if;
end;
$$;

do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000004');
begin
  perform public.aani_qi_confirm_payment(v_order, 'qi-ref-3', 25000, 'evt-service-2', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  if (select count(*) from public.aani_service_entitlements where order_id = v_order) <> 1 then
    raise exception 'تكرار إشعار الخدمة لا يكرر الاستحقاق';
  end if;
  if (select count(*) from public.aani_qi_purchase_orders where kind = 'service') <> 1 then
    raise exception 'طلب خدمة واحد فقط أُنشئ';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 9) الاسترداد الكامل خادمي: الجزئي يُرفض، ثم عكس العملات وإلغاء الاستحقاق
-- ---------------------------------------------------------------------
do $$
declare
  v_coin uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000001');
  v_service uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000004');
  v_result jsonb;
  v_again jsonb;
  v_rejected boolean := false;
begin
  -- استرداد جزئي: يُرفض، ولا يعكس العملات ولا يغيّر حالة الطلب.
  begin
    perform public.aani_qi_refund_payment(v_coin, 'evt-refund-partial', 'qi-refund-partial', 10000);
  exception when others then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'الاسترداد الجزئي يجب أن يُرفض';
  end if;
  if (select status from public.aani_qi_purchase_orders where id = v_coin) <> 'paid' then
    raise exception 'الاسترداد المرفوض لا يغيّر حالة الطلب';
  end if;
  if (select balance from public.user_wallets where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 500 then
    raise exception 'الاسترداد المرفوض لا يعكس العملات';
  end if;
  if exists (select 1 from public.aani_qi_refunds) then
    raise exception 'الاسترداد المرفوض لا يُسجَّل';
  end if;

  v_result := public.aani_qi_refund_payment(v_coin, 'evt-refund-1', 'qi-refund-1', 25000);
  if (v_result ->> 'status') <> 'refunded' then
    raise exception 'حالة الطلب بعد الاسترداد غير صحيحة: %', v_result;
  end if;
  if (select balance from public.user_wallets where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 0 then
    raise exception 'الاسترداد يجب أن يعكس العملات في حدود الرصيد';
  end if;

  v_again := public.aani_qi_refund_payment(v_coin, 'evt-refund-2', 'qi-refund-2', 25000);
  if (v_again ->> 'duplicate')::boolean is not true then
    raise exception 'الاسترداد لا يُسجَّل مرتين: %', v_again;
  end if;

  perform public.aani_qi_refund_payment(v_service, 'evt-refund-3', 'qi-refund-3', 25000);
  if (select count(*) from public.aani_service_entitlements where order_id = v_service and status = 'revoked') <> 1 then
    raise exception 'الاسترداد يجب أن يلغي استحقاق الخدمة';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 10) الحفاظ على القائم: Sandbox والهدايا والمحفظة
-- ---------------------------------------------------------------------
do $$
begin
  if (select count(*) from sandbox.top_ups) <> 1 then
    raise exception 'Sandbox يجب ألّا يتغيّر من مشتريات Qi';
  end if;
  if (select count(*) from public.gifts) <> 1
     or (select count(*) from public.gift_transactions) <> 0 then
    raise exception 'الهدايا يجب ألّا تتغيّر من مشتريات Qi';
  end if;
  if (select count(*) from public.user_wallets) <> 1 then
    raise exception 'لا محافظ إضافية غير محفظة المستخدم';
  end if;
  if (select count(*) from public.aani_qi_refunds) <> 2
     or (select count(distinct order_id) from public.aani_qi_refunds) <> 2 then
    raise exception 'صف استرداد واحد فقط لكل طلب مردود';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 11) مصادر الأرصدة: التأكيد يضيف إلى paid وحده، والاسترداد لا يمسّ
--     free/legacy ولا يجعل paid سالباً، والنقص يُسجَّل للمراجعة
--     (بعد تطبيق 20280107000000_aani_wallet_balance_sources.sql)
-- ---------------------------------------------------------------------
insert into public.profiles (id, is_verified) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', false);

insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 300, 200, 0, 500);

set local role authenticated;
select set_config('aani.test_uid', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', true);
select public.aani_qi_create_purchase_order(
  'coin_pack', 'q1', '10000000-0000-4000-8000-000000000006'
);
reset role;

do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000006');
  v_wallet public.user_wallets%rowtype;
  v_result jsonb;
begin
  v_result := public.aani_qi_confirm_payment(
    v_order, 'qi-ref-4', 25000, 'evt-sources-credit-1', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  );
  if (v_result ->> 'credited')::boolean is not true then
    raise exception 'التأكيد يجب أن يضيف العملات: %', v_result;
  end if;

  select * into v_wallet from public.user_wallets where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  if v_wallet.paid_balance <> 500 then
    raise exception 'التأكيد يضيف إلى paid فقط (paid=%)', v_wallet.paid_balance;
  end if;
  if v_wallet.free_balance <> 300 or v_wallet.legacy_balance <> 200 then
    raise exception 'التأكيد يجب ألّا يمسّ free/legacy (free %, legacy %)',
      v_wallet.free_balance, v_wallet.legacy_balance;
  end if;
  if v_wallet.balance <> 1000
     or v_wallet.balance <> v_wallet.free_balance + v_wallet.legacy_balance + v_wallet.paid_balance then
    raise exception 'الإجمالي بعد التأكيد لا يطابق المصادر (balance=%)', v_wallet.balance;
  end if;

  if (select count(*) from public.aani_wallet_ledger
      where reference = v_order and movement_type = 'qi_credit' and source = 'paid_balance'
        and amount = 500 and balance_after = 1000) <> 1 then
    raise exception 'سجل التأكيد يجب أن يكون صفاً واحداً على paid_balance = 500';
  end if;
  if exists (select 1 from public.aani_wallet_ledger
             where reference = v_order and movement_type = 'qi_credit'
               and source in ('free_balance', 'legacy_balance')) then
    raise exception 'سجل التأكيد يجب ألّا يمسّ free/legacy';
  end if;
end;
$$;

do $$
declare
  v_order uuid := (select id from public.aani_qi_purchase_orders where idempotency_key = '10000000-0000-4000-8000-000000000006');
  v_wallet public.user_wallets%rowtype;
  v_result jsonb;
  v_again jsonb;
begin
  -- استهلاك جزء من المدفوع (كما يفعل إرسال الهدايا) قبل الاسترداد.
  update public.user_wallets
  set paid_balance = 100, balance = 600
  where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  v_result := public.aani_qi_refund_payment(v_order, 'evt-sources-refund-1', 'qi-refund-sources-1', 25000);
  if (v_result ->> 'status') <> 'refunded' then
    raise exception 'حالة الطلب بعد الاسترداد غير صحيحة: %', v_result;
  end if;
  if (v_result ->> 'coins_reversed')::integer <> 0 then
    raise exception 'لا عكس جزئي عند نقص المدفوع: %', v_result;
  end if;
  if (v_result ->> 'coins_shortfall')::integer <> 400 then
    raise exception 'النقص = ما تبقّى من عملات الطلب غير المدفوع (400): %', v_result;
  end if;
  if (v_result ->> 'review_required')::boolean is not true then
    raise exception 'الاسترداد المتعذر يجب أن يُسجَّل للمراجعة: %', v_result;
  end if;

  select * into v_wallet from public.user_wallets where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  if v_wallet.free_balance <> 300 or v_wallet.legacy_balance <> 200 then
    raise exception 'الاسترداد يجب ألّا يمسّ free/legacy (free %, legacy %)',
      v_wallet.free_balance, v_wallet.legacy_balance;
  end if;
  if v_wallet.paid_balance <> 100 or v_wallet.balance <> 600 then
    raise exception 'الاسترداد يجب ألّا يخصم من paid عند النقص (paid %, balance %)',
      v_wallet.paid_balance, v_wallet.balance;
  end if;

  if (select count(*) from public.aani_qi_refunds where order_id = v_order
        and coins_reversed = 0 and coins_shortfall = 400) <> 1 then
    raise exception 'صف استرداد واحد فقط بنقص 400';
  end if;
  if (select count(*) from public.aani_wallet_balance_reviews
      where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
        and reason = 'refund_shortfall' and required_amount = 500) <> 1 then
    raise exception 'مراجعة إدارية واحدة فقط للنقص';
  end if;
  if (select count(*) from public.aani_wallet_ledger
      where reference = v_order and movement_type = 'admin_review'
        and source = 'paid_balance' and amount = 0) <> 1 then
    raise exception 'حركة مراجعة واحدة فقط في السجل';
  end if;

  -- الحدث نفسه/الطلب المسترد لا يُسجَّل مرتين ولا يكرر المراجعة.
  v_again := public.aani_qi_refund_payment(v_order, 'evt-sources-refund-2', 'qi-refund-sources-2', 25000);
  if (v_again ->> 'duplicate')::boolean is not true then
    raise exception 'إعادة الاسترداد يجب أن تكون duplicate: %', v_again;
  end if;
  if (select count(*) from public.aani_wallet_balance_reviews
      where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
        and reason = 'refund_shortfall') <> 1 then
    raise exception 'إعادة الاسترداد يجب ألّا تكرر المراجعة';
  end if;
  if (select count(*) from public.aani_wallet_ledger
      where reference = v_order and movement_type = 'admin_review') <> 1 then
    raise exception 'إعادة الاسترداد يجب ألّا تكرر حركة المراجعة';
  end if;
end;
$$;

rollback;
