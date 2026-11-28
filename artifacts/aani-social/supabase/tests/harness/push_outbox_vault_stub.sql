-- Stand-in for Supabase Vault on the throwaway CI PostgreSQL only: the view the
-- migration checks for (vault.decrypted_secrets) and the two settings it reads,
-- with the production names (`project_url`, `push_worker_secret`).
--
-- CI placeholder values only. `project_url` carries the production project host,
-- because the migration accepts that project alone and rejects every other one,
-- including a well-formed Supabase project. It carries no function path, so the
-- test proves the migration builds the endpoint itself. The secret is a fixed
-- placeholder that is not a secret and never leaves this database.

begin;

create schema if not exists vault;

create table if not exists vault.secrets (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  secret text not null
);

create or replace view vault.decrypted_secrets as
  select secret.id, secret.name, secret.secret as decrypted_secret
  from vault.secrets as secret;

insert into vault.secrets (name, secret) values
  ('project_url', 'https://auqqqwfjxrxizlmeweka.supabase.co'),
  ('push_worker_secret', 'ci-only-placeholder-not-a-secret')
on conflict (name) do update set secret = excluded.secret;

commit;
