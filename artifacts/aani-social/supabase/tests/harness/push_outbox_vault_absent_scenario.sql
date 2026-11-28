-- CI scenario: Vault is not configured at all (vault.decrypted_secrets does not
-- exist). The trigger must skip silently and the task insert must succeed.

begin;

drop view if exists vault.decrypted_secrets;

commit;
