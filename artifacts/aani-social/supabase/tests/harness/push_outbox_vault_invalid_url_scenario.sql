-- CI scenario: both settings exist but `project_url` is not an https URL, so no
-- function URL can be built. The trigger must skip instead of queueing a request
-- to a host that cannot be right.

begin;

update vault.secrets
set secret = 'ci-only-not-a-url'
where name = 'project_url';

commit;
