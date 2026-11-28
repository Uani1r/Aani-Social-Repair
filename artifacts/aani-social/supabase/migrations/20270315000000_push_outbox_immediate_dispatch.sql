-- إرسال فوري لمهمة إشعار جديدة بدل انتظار دورة Cron.
--
-- المشكلة: public.notification_outbox يُملأ داخل معاملة الرسالة، لكن لا شيء في
-- القاعدة يبدأ معالجته. العامل push-outbox يُستدعى من خارج القاعدة (Cron
-- `push-outbox-every-minute` أو يدوياً)، فزمن الانتظار = دورة الاستدعاء +
-- backoff. لا يوجد في المستودع أي `cron.schedule` لعامل الإرسال، ولا أي إرسال
-- فوري عند الإدراج.
--
-- الحل: trigger بعد الإدراج ينادي العامل عبر pg_net (net.http_post) بلا انتظار.
-- pg_net يضع الطلب في طابور داخلي ويعود فوراً، فلا يُبطئ حفظ الرسالة ولا
-- يُفشله إذا تعطّلت الدالة أو الشبكة.
--
-- — هذا الترحيل خاص بمشروع الإنتاج auqqqwfjxrxizlmeweka —
--
-- العنوان الوحيد المقبول هو مشروع الإنتاج هذا. بحثت عن طريقة موثوقة لاشتقاق
-- معرّف المشروع من داخل القاعدة فلم أجد: Supabase المُدار لا يوثّق أي GUC
-- (`current_setting`) يحمل معرّف المشروع أو عنوانه، والمصدر الوحيد المتاح في
-- القاعدة هو `vault.secrets` نفسه — وهو ما نتحقق منه، فالدوران مرفوض كدليل.
-- لذلك يُثبَّت المعرّف صريحاً هنا، كما يثبّته أصلاً
-- `deploy-account-functions.sh` (PROJECT_REF) و`src/lib/supabase.ts`
-- (FALLBACK_SUPABASE_URL) في هذا المستودع. لو انتقل المشروع، يُعاد كتابة هذا
-- الترحيل بالمعرّف الجديد ولا يُطبَّق كما هو على مشروع آخر (سيتخطى كل إدراج
-- بهدوء، وهو الفشل الآمن).
--
-- الإعدادات في Vault بأسمائها الفعلية في المشروع (لا أسماء بديلة):
--   * project_url        = عنوان مشروع الإنتاج نفسه: إمّا
--                          `https://auqqqwfjxrxizlmeweka.supabase.co` أو عنوان
--                          دالته `…/functions/v1/push-outbox`، وشرطة أخيرة مسموحة.
--   * push_worker_secret = السرّ نفسه الذي يتحقق منه العامل (PUSH_WORKER_SECRET).
-- لا عنوان آخر مقبول: لا مشروع Supabase آخر ولو كان صحيح الصياغة، ولا أي مضيف
-- غيره، ولا userinfo ولا منفذ ولا query ولا fragment ولا مسار آخر.
-- ولا `btrim`: المسافات المحيطة لا تُقبل بصمت، بل تُرفض (لا تطابق)، فتُترك
-- القيمة كما هي. والسرّ يُستخدم كما هو.
--
-- الضوابط:
--   * بلا pg_net أو بلا الإعدادين أو نقص أحدهما أو عنوان مرفوض: لا شيء يحدث،
--     ولا يُرسل `push_worker_secret` إلى أي عنوان، والمهمة تبقى محفوظة ويكملها
--     Cron الاحتياطي كما اليوم.
--   * كل الحارس داخل exception: أي فشل لا يُفشل إدراج المهمة.
--   * لا تغيير في Cron (`push-outbox-every-minute` يبقى مسار استرداد) ولا في
--     حالات المهمة ولا في منع التكرار: العاملان يتقاسمان
--     aani_claim_notification_outbox (FOR UPDATE SKIP LOCKED)، وصفوف التسليم
--     الفريدة (outbox_id, device_token_id) تمنع إرسالاً مزدوجاً.
--
-- لم يُطبَّق هذا الترحيل على أي مشروع. يُطبَّق يدوياً بعد المراجعة والموافقة
-- (راجع docs/PUSH_LATENCY_AR.md §9).

begin;

create or replace function public.aani_dispatch_push_outbox_immediate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  project_url text;
  worker_secret text;
  -- العنوان النهائي ثابت لهذا المشروع: لا يُبنى من نص الإعداد.
  endpoint text := 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox';
  has_pg_net boolean := false;
begin
  begin
    select exists (
      select 1
      from pg_catalog.pg_proc as proc
      join pg_catalog.pg_namespace as namespace on namespace.oid = proc.pronamespace
      where namespace.nspname = 'net' and proc.proname = 'http_post'
    ) into has_pg_net;

    if not has_pg_net then
      return new;
    end if;
    if pg_catalog.to_regclass('vault.decrypted_secrets') is null then
      return new;
    end if;

    select secret.decrypted_secret into project_url
    from vault.decrypted_secrets as secret
    where secret.name = 'project_url'
    limit 1;

    select secret.decrypted_secret into worker_secret
    from vault.decrypted_secrets as secret
    where secret.name = 'push_worker_secret'
    limit 1;

    -- نقص أي إعداد أو قيمة فارغة: لا إرسال، والمهمة تبقى للـCron الاحتياطي.
    if project_url is null or worker_secret is null
      or project_url = '' or worker_secret = '' then
      return new;
    end if;

    -- مشروع الإنتاج وحده: عنوانه الأساسي أو عنوان دالته، وشرطة أخيرة مسموحة.
    -- أي قيمة أخرى (مشروع آخر، مضيف آخر، userinfo، منفذ، query، fragment،
    -- مسار آخر، مسافات محيطة) لا تطابق، فلا يُرسل شيء.
    if project_url not in (
      'https://auqqqwfjxrxizlmeweka.supabase.co',
      'https://auqqqwfjxrxizlmeweka.supabase.co/',
      'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox',
      'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox/'
    ) then
      return new;
    end if;

    perform net.http_post(
      url := endpoint,
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-push-worker-secret', worker_secret
      ),
      body := jsonb_build_object('task_id', new.id, 'source', 'outbox_insert'),
      timeout_milliseconds := 5000
    );
  exception
    when others then
      -- الإرسال الفوري لا يُفشل حفظ المهمة: Cron الاحتياطي يكملها.
      raise notice 'aani_dispatch_push_outbox_immediate: skipped (%)', sqlerrm;
  end;
  return new;
end
$$;

revoke all on function public.aani_dispatch_push_outbox_immediate() from public, anon, authenticated;

drop trigger if exists aani_dispatch_push_outbox_immediate on public.notification_outbox;
create trigger aani_dispatch_push_outbox_immediate
after insert on public.notification_outbox
for each row execute function public.aani_dispatch_push_outbox_immediate();

notify pgrst, 'reload schema';

commit;
