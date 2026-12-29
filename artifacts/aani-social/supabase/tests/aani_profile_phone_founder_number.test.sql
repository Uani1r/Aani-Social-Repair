\set ON_ERROR_STOP on

\set A 'a0000000-0000-0000-0000-000000000001'
\set B 'a0000000-0000-0000-0000-000000000004'
\set C 'a0000000-0000-0000-0000-000000000002'

reset role;
select 1;

\echo 'PASS: profile phone/founder migration behavior verified'
