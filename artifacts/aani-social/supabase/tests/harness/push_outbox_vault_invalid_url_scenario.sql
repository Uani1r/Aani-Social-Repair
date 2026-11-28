-- CI scenario: both settings exist but `project_url` is not an allowed Supabase
-- project URL, so no endpoint can be built and the secret must not be sent
-- anywhere. The trigger must skip; the insert must still succeed.

begin;

update vault.secrets
set secret = 'https://evil.example'
where name = 'project_url';

commit;
