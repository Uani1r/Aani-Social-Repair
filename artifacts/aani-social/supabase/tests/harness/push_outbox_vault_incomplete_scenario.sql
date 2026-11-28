-- CI scenario: Vault exists and the view exists, but the two settings were never
-- created — the exact state of a project right after the migration is applied and
-- before the owner creates `project_url` and `push_worker_secret`.

begin;

delete from vault.secrets
where name in ('project_url', 'push_worker_secret');

commit;
