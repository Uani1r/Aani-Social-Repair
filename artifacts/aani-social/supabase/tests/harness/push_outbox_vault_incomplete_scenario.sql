-- CI scenario: Vault exists and the view exists, but the two settings were never
-- created — the exact state of a project right after the migration is applied and
-- before the owner creates the secrets. The trigger must skip silently.

begin;

delete from vault.secrets
where name in ('push_outbox_worker_url', 'push_outbox_worker_secret');

commit;
