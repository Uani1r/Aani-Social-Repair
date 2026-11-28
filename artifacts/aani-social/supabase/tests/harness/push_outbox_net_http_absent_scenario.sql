-- CI scenario: pg_net is not installed in this database (net.http_post is
-- absent), while the recording table stays so the test can prove no request was
-- created. The task insert must still succeed.

begin;

drop function if exists net.http_post(text, jsonb, jsonb, jsonb, integer);

commit;
