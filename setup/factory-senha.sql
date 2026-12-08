-- OGURI · Senha padrão do Data Link pela aba Factory.
-- A Factory põe essa senha em cada conta nova que cria. Antes ela só podia vir
-- da importação do JSON; agora cada usuário define a sua no painel.
-- Rode UMA vez no Supabase (SQL Editor). Não apaga nem altera nenhuma conta.
-- Precisa de setup/contas-manuais.sql já aplicado.

begin;

-- Novo tipo de pedido na fila que o worker já lê.
alter table public.oguri_account_requests drop constraint if exists oguri_account_requests_kind_check;
alter table public.oguri_account_requests add constraint oguri_account_requests_kind_check
  check (kind in ('add','remove','reorder','factory_password'));
alter table public.oguri_account_requests drop constraint if exists oguri_account_requests_shape;
alter table public.oguri_account_requests add constraint oguri_account_requests_shape check (
  (kind = 'add'     and trainer_id is not null and label is not null) or
  (kind = 'remove'  and trainer_id is not null) or
  (kind = 'reorder' and trainer_order is not null) or
  (kind = 'factory_password' and (secret is not null or status <> 'pending'))
);

-- O site nunca lê a senha de volta (a coluna secret não é liberada para ele);
-- o worker a grava no cofre criptografado e apaga daqui.
create or replace function public.oguri_request_factory_password(p_password text)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__account_request_owner(); v_id uuid;
begin
  if p_password is null or p_password !~ '^[A-Za-z0-9]{8,16}$'
     or p_password !~ '[A-Za-z]' or p_password !~ '[0-9]' then
    raise exception 'Senha: 8 a 16 letras e números, com pelo menos uma letra e um número.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(21470008, pg_catalog.hashtext(v_user::text));
  update public.oguri_account_requests
     set status = 'error', secret = null, message = 'Substituído por uma senha mais nova.', processed_at = now()
   where owner_id = v_user and status = 'pending' and kind = 'factory_password';
  insert into public.oguri_account_requests (owner_id, kind, secret)
  values (v_user, 'factory_password', p_password) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.oguri_request_factory_password(text) from public, anon;
grant execute on function public.oguri_request_factory_password(text) to authenticated;

commit;
