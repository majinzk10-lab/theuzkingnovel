-- 0013: o backend (service role) precisa de acesso total às tabelas de acesso.
grant all on public.invite_codes to service_role;
grant all on public.site_settings to service_role;
grant all on public.access_attempts to service_role;
