\set ON_ERROR_STOP on

\set A 'a0000000-0000-0000-0000-000000000001'
\set B 'a0000000-0000-0000-0000-000000000004'

reset role;
update public.profiles
set phone_number = '12345',
    show_phone = false,
    website = 'https://a.example',
    show_website = false,
    founder_number = 1,
    show_founder_number = false
where id = :'A'::uuid;

\echo 'PASS'

update public.profiles
set phone_number = '67890',
    show_phone = true,
    website = 'https://b.example',
    show_website = true,
    founder_number = 2,
    show_founder_number = true
where id = 'a0000000-0000-0000-0000-000000000004'::uuid;

\echo 'PASS2'
