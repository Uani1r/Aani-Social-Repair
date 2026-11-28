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
-- الإعدادات في Vault بأسمائها الفعلية في المشروع (لا أسماء بديلة):
--   * project_url        = عنوان مشروع Supabase نفسه (https://<ref>.supabase.co).
--   * push_worker_secret = السرّ نفسه الذي يتحقق منه العامل (PUSH_WORKER_SECRET).
-- عنوان الدالة يُبنى من project_url: <project_url>/functions/v1/push-outbox.
-- لا عنوان مكتوب في هذا الملف، ولا سرّ في المستودع، ولا طباعة لأي قيمة.
--
-- الضوابط:
--   * بلا pg_net أو بلا الإعدادين أو نقص أحدهما أو عنوان غير صالح: لا شيء يحدث،
--     والمهمة تبقى محفوظة ويكملها Cron الاحتياطي كما اليوم.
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
  endpoint text;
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

    project_url := btrim(coalesce(project_url, ''));
    worker_secret := btrim(coalesce(worker_secret, ''));
    -- نقص أي إعداد: لا إرسال، والمهمة تبقى للـCron الاحتياطي.
    if project_url = '' or worker_secret = '' then
      return new;
    end if;

    -- عنوان الدالة من عنوان المشروع، وبلا تكرار للمسار إن كان مضمّناً.
    endpoint := rtrim(project_url, '/');
    if endpoint !~ '^https://' then
      return new;
    end if;
    if endpoint not like '%/functions/v1/push-outbox' then
      endpoint := endpoint || '/functions/v1/push-outbox';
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
