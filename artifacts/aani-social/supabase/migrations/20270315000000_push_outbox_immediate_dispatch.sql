-- إرسال فوري لمهمة إشعار جديدة بدل انتظار دورة Cron.
--
-- المشكلة: public.notification_outbox يُملأ داخل معاملة الرسالة، لكن لا شيء في
-- القاعدة يبدأ معالجته. العامل push-outbox يُستدعى من خارج القاعدة (Cron أو
-- يدوياً)، فزمن الانتظار = دورة الاستدعاء + backoff. لا يوجد في المستودع أي
-- cron.schedule لعامل الإرسال، ولا أي إرسال فوري عند الإدراج.
--
-- الحل: trigger بعد الإدراج ينادي العامل عبر pg_net (net.http_post) بلا انتظار.
-- pg_net يضع الطلب في طابور داخلي ويعود فوراً، فلا يُبطئ حفظ الرسالة ولا
-- يُفشله إذا تعطّلت الدالة أو الشبكة.
--
-- الضوابط:
--   * عنوان العامل والسرّ يُقرآن من Vault (`push_outbox_worker_url` و
--     `push_outbox_worker_secret`) — لا سرّ في هذا الملف ولا في المستودع.
--   * بلا pg_net أو بلا الإعدادين: لا شيء يحدث، والمهمة تبقى محفوظة ويكملها
--     Cron الاحتياطي كما اليوم.
--   * كل الحارس داخل exception: أي فشل لا يُفشل إدراج المهمة.
--   * لا تغيير في Cron ولا في حالات المهمة ولا في منع التكرار: العاملان
--     يتقاسمان aani_claim_notification_outbox (FOR UPDATE SKIP LOCKED)، وصفوف
--     التسليم الفريدة (outbox_id, device_token_id) تمنع إرسالاً مزدوجاً.
--
-- لم يُطبَّق هذا الترحيل على أي مشروع. يُطبَّق يدوياً بعد المراجعة، بعد إنشاء
-- السرّين في Vault (راجع docs/PUSH_LATENCY_AR.md).

begin;

create or replace function public.aani_dispatch_push_outbox_immediate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  worker_url text;
  worker_secret text;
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

    select secret.decrypted_secret into worker_url
    from vault.decrypted_secrets as secret
    where secret.name = 'push_outbox_worker_url'
    limit 1;

    select secret.decrypted_secret into worker_secret
    from vault.decrypted_secrets as secret
    where secret.name = 'push_outbox_worker_secret'
    limit 1;

    if coalesce(btrim(worker_url), '') = '' or coalesce(btrim(worker_secret), '') = '' then
      return new;
    end if;

    perform net.http_post(
      url := worker_url,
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
