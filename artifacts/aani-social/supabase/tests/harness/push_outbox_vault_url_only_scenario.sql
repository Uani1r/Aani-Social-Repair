-- CI scenario: only one of the two settings exists — `project_url` is there and
-- `push_worker_secret` is missing. The trigger must skip and the insert must
-- still succeed.

begin;

delete from vault.secrets where name = 'push_worker_secret';

commit;
