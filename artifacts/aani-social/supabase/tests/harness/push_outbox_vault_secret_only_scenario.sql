-- CI scenario: only one of the two settings exists — `push_worker_secret` is
-- there and `project_url` is missing. The trigger must skip and the insert must
-- still succeed.

begin;

delete from vault.secrets where name = 'project_url';

commit;
