-- Stand-in for Supabase Vault on the throwaway CI PostgreSQL only: the view the
-- migration checks for (vault.decrypted_secrets) and the two secret names it
-- reads. The values are fixed CI placeholders, never a secret and never a real
-- endpoint, and they exist in this database alone.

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
  ('push_outbox_worker_url', 'https://ci-only.invalid/functions/v1/push-outbox'),
  ('push_outbox_worker_secret', 'ci-only-placeholder-not-a-secret')
on conflict (name) do update set secret = excluded.secret;

commit;
