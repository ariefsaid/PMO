-- Reverse of 3205_labour_rate_login_link.sql. Rates that moved to a person stay there.
drop trigger labour_rate_login_link on public.people;
drop function public.labour_rate_login_link();
drop trigger zz_labour_rate_login_before on public.people;
drop function public.labour_rate_login_before();
