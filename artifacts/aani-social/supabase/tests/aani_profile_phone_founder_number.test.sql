\set ON_ERROR_STOP on

\set A 'a0000000-0000-0000-0000-000000000001'

reset role;
select set_config('request.jwt.claim.sub', :'A', false);

select (select phone_number from public.aani_public_profile(:'A'::uuid));

reset role;
select set_config('request.jwt.claim.sub', '', false);

\echo 'PASS'
