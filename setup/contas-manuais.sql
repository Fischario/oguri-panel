-- OGURI · Contas pelo painel: adicionar (Data Link), reordenar e remover.
-- Rode UMA vez no Supabase (SQL Editor). Não altera nem apaga nada existente.
--
-- A senha do Data Link fica só até o worker aplicar o pedido (até ~30 s com o
-- worker ligado). Ela nunca pode ser lida pelo site: a coluna `secret` não é
-- liberada para leitura, e o worker apaga o valor depois de usar.

create table if not exists public.oguri_account_requests (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('add','remove','reorder')),
  trainer_id    text check (trainer_id ~ '^[0-9]{6,20}$'),
  label         text check (char_length(label) between 1 and 15),
  secret        text check (char_length(secret) between 1 and 64),
  trainer_order text[] check (cardinality(trainer_order) between 1 and 3000),
  status        text not null default 'pending' check (status in ('pending','done','error')),
  message       text check (char_length(message) <= 300),
  created_at    timestamptz not null default now(),
  processed_at  timestamptz,
  constraint oguri_account_requests_shape check (
    (kind = 'add'     and trainer_id is not null and label is not null) or
    (kind = 'remove'  and trainer_id is not null) or
    (kind = 'reorder' and trainer_order is not null)
  )
);
create index if not exists oguri_account_requests_pending
  on public.oguri_account_requests (owner_id, created_at) where status = 'pending';

alter table public.oguri_account_requests enable row level security;

-- O site só LÊ o andamento (nunca a senha) e só cria pedidos pelas funções abaixo.
revoke all on public.oguri_account_requests from anon, authenticated;
grant select (id, kind, trainer_id, label, status, message, created_at, processed_at)
  on public.oguri_account_requests to authenticated;

-- O worker (chave secreta) lê os pedidos e marca o resultado.
grant select, update on public.oguri_account_requests to service_role;
drop policy if exists oguri_account_requests_owner_read on public.oguri_account_requests;
create policy oguri_account_requests_owner_read on public.oguri_account_requests
  for select to authenticated
  using (owner_id = (select auth.uid())
         and exists (select 1 from public.oguri_owner_access a where a.user_id = (select auth.uid())));

create or replace function public.oguri__account_request_owner()
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := (select auth.uid());
begin
  if v_user is null or not exists (select 1 from public.oguri_owner_access where user_id = v_user) then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  -- Freio contra cliques repetidos: no máximo 30 pedidos na fila.
  if (select count(*) from public.oguri_account_requests where owner_id = v_user and status = 'pending') >= 30 then
    raise exception 'Muitos pedidos na fila; aguarde o worker aplicar.' using errcode = '54000';
  end if;
  return v_user;
end $$;
revoke all on function public.oguri__account_request_owner() from public, anon, authenticated;

create or replace function public.oguri_request_account_add(p_trainer_id text, p_label text, p_password text)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__account_request_owner(); v_id uuid;
begin
  p_trainer_id := btrim(coalesce(p_trainer_id,''));
  p_label := btrim(coalesce(p_label,''));
  if p_trainer_id !~ '^[0-9]{6,20}$' then raise exception 'Trainer ID inválido.' using errcode = '22023'; end if;
  if char_length(p_label) not between 1 and 15 or p_label ~ '[<>[:cntrl:]]' then
    raise exception 'Nome deve ter de 1 a 15 caracteres, sem < ou >.' using errcode = '22023';
  end if;
  if p_password is null or char_length(p_password) not between 1 and 64 or p_password ~ '[[:cntrl:]]' then
    raise exception 'Senha do Data Link inválida.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(21470006, pg_catalog.hashtext(v_user::text || ':' || p_trainer_id));
  if exists (select 1 from public.oguri_account_requests where owner_id = v_user and status = 'pending'
             and kind = 'add' and trainer_id = p_trainer_id) then
    raise exception 'Esta conta já está na fila para ser adicionada.' using errcode = '23505';
  end if;
  insert into public.oguri_account_requests (owner_id, kind, trainer_id, label, secret)
  values (v_user, 'add', p_trainer_id, p_label, p_password) returning id into v_id;
  return v_id;
end $$;

create or replace function public.oguri_request_account_remove(p_trainer_id text)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__account_request_owner(); v_id uuid;
begin
  if p_trainer_id is null or p_trainer_id !~ '^[0-9]{6,20}$' then
    raise exception 'Trainer ID inválido.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(21470006, pg_catalog.hashtext(v_user::text || ':' || p_trainer_id));
  select id into v_id from public.oguri_account_requests where owner_id = v_user and status = 'pending'
     and kind = 'remove' and trainer_id = p_trainer_id limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.oguri_account_requests (owner_id, kind, trainer_id)
  values (v_user, 'remove', p_trainer_id) returning id into v_id;
  return v_id;
end $$;

create or replace function public.oguri_request_account_reorder(p_trainer_ids text[])
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__account_request_owner(); v_id uuid;
begin
  if p_trainer_ids is null or cardinality(p_trainer_ids) not between 1 and 3000
     or exists (select 1 from unnest(p_trainer_ids) t where t is null or t !~ '^[0-9]{6,20}$')
     or (select count(distinct t) from unnest(p_trainer_ids) t) <> cardinality(p_trainer_ids) then
    raise exception 'Lista de ordem inválida.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(21470006, pg_catalog.hashtext(v_user::text || ':reorder'));
  -- Só a última ordem enviada importa: substitui um pedido ainda não aplicado.
  update public.oguri_account_requests set status = 'error', message = 'Substituído por uma ordem mais nova.',
         processed_at = now()
   where owner_id = v_user and status = 'pending' and kind = 'reorder';
  insert into public.oguri_account_requests (owner_id, kind, trainer_order)
  values (v_user, 'reorder', p_trainer_ids) returning id into v_id;
  return v_id;
end $$;

revoke all on function public.oguri_request_account_add(text,text,text) from public, anon;
revoke all on function public.oguri_request_account_remove(text) from public, anon;
revoke all on function public.oguri_request_account_reorder(text[]) from public, anon;
grant execute on function public.oguri_request_account_add(text,text,text) to authenticated;
grant execute on function public.oguri_request_account_remove(text) to authenticated;
grant execute on function public.oguri_request_account_reorder(text[]) to authenticated;
