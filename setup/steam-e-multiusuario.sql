-- OGURI · Conta Steam pelo painel + vários usuários (cada um com o seu worker).
-- Rode UMA vez no Supabase (SQL Editor). NÃO apaga nem altera contas, o cofre,
-- o histórico ou o checkpoint: só afrouxa as travas "só existe o dono 1" e cria
-- a fila de login Steam. Tudo roda numa transação: ou entra inteiro, ou nada.
--
-- Depois de rodar, o seu usuário continua sendo o 1. Para liberar outro usuário
-- (já criado em Authentication → Users), rode:
--   insert into public.oguri_owner_access (slot, user_id) values (2, '<uuid do usuário>');
-- e suba para ele um worker próprio (outro serviço, OGURI_SUPABASE_OWNER_ID = esse uuid
-- e uma OGURI_VAULT_KEY só dele).

begin;

-- 1) Um "slot" por usuário (1, 2, 3…) em vez de só o 1.
alter table public.oguri_owner_access drop constraint if exists oguri_owner_access_slot_check;
alter table public.oguri_owner_access add constraint oguri_owner_access_slot_check check (slot between 1 and 20);

alter table public.oguri_private_accounts drop constraint if exists oguri_private_accounts_slot_check;
alter table public.oguri_private_accounts add constraint oguri_private_accounts_slot_check check (slot between 1 and 20);
create unique index if not exists oguri_private_accounts_owner_key on public.oguri_private_accounts (owner_id);

alter table public.oguri_monitor_state drop constraint if exists oguri_monitor_state_id_check;
alter table public.oguri_monitor_state add constraint oguri_monitor_state_id_check check (id between 1 and 20);
create unique index if not exists oguri_monitor_state_owner_key on public.oguri_monitor_state (owner_id);

-- O cofre e o monitor de um usuário nunca podem passar para outro.
create or replace function public.oguri__keep_owner()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id não pode mudar.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.oguri__keep_owner() from public, anon, authenticated;
drop trigger if exists oguri_private_accounts_keep_owner on public.oguri_private_accounts;
create trigger oguri_private_accounts_keep_owner before update on public.oguri_private_accounts
  for each row execute function public.oguri__keep_owner();
drop trigger if exists oguri_monitor_state_keep_owner on public.oguri_monitor_state;
create trigger oguri_monitor_state_keep_owner before update on public.oguri_monitor_state
  for each row execute function public.oguri__keep_owner();

-- 2) Trava de instância por usuário (o worker de um não espera o do outro).
alter table public.oguri_worker_lease drop constraint if exists oguri_worker_lease_id_check;
alter table public.oguri_worker_lease add constraint oguri_worker_lease_id_check check (id between 1 and 20);

create or replace function public.oguri_acquire_worker_lease(p_holder text, p_ttl_seconds integer, p_slot integer)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if p_holder is null or length(p_holder) = 0 or p_ttl_seconds not between 15 and 600 or p_slot not between 1 and 20 then
    return false;
  end if;
  insert into public.oguri_worker_lease as l (id, holder, expires_at)
  values (p_slot, p_holder, now() + make_interval(secs => p_ttl_seconds))
  on conflict (id) do update
    set holder = excluded.holder, expires_at = excluded.expires_at, updated_at = now()
    where l.holder = excluded.holder or l.expires_at < now();
  return found;
end $$;
create or replace function public.oguri_release_worker_lease(p_holder text, p_slot integer)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  delete from public.oguri_worker_lease where id = p_slot and holder = p_holder;
  return found;
end $$;
revoke all on function public.oguri_acquire_worker_lease(text, integer, integer) from public, anon, authenticated;
revoke all on function public.oguri_release_worker_lease(text, integer) from public, anon, authenticated;
grant execute on function public.oguri_acquire_worker_lease(text, integer, integer) to service_role;
grant execute on function public.oguri_release_worker_lease(text, integer) to service_role;

-- 3) Fila de login Steam (aba "Steam" do painel).
-- A senha chega CRIPTOGRAFADA pelo navegador com a chave pública do worker
-- (secret_box); só o worker abre, e ele apaga o valor assim que lê. O site não
-- consegue ler secret_box nem guard_code.
create table if not exists public.oguri_steam_logins (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references auth.users(id) on delete cascade,
  account_name  text not null check (account_name ~ '^[A-Za-z0-9_]{3,64}$'),
  secret_box    text check (char_length(secret_box) <= 4096),
  guard_code    text check (guard_code ~ '^[A-Z0-9]{5}$'),
  status        text not null default 'pending'
                check (status in ('pending','working','needs_code','done','error','cancelled')),
  guard_kind    text check (guard_kind in ('email','app')),
  guard_detail  text check (char_length(guard_detail) <= 80),
  message       text check (char_length(message) <= 300),
  steam_id_tail text check (steam_id_tail ~ '^[0-9]{4}$'),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists oguri_steam_logins_owner on public.oguri_steam_logins (owner_id, created_at desc);

alter table public.oguri_steam_logins enable row level security;
revoke all on public.oguri_steam_logins from anon, authenticated;
grant select (id, account_name, status, guard_kind, guard_detail, message, steam_id_tail, created_at, updated_at)
  on public.oguri_steam_logins to authenticated;
-- O worker (chave secreta) lê os pedidos e atualiza o andamento. Este projeto
-- não dá essa permissão sozinho em tabelas novas.
grant select, update on public.oguri_steam_logins to service_role;
drop policy if exists oguri_steam_logins_owner_read on public.oguri_steam_logins;
create policy oguri_steam_logins_owner_read on public.oguri_steam_logins
  for select to authenticated
  using (owner_id = (select auth.uid())
         and exists (select 1 from public.oguri_owner_access a where a.user_id = (select auth.uid())));

create or replace function public.oguri__steam_owner()
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := (select auth.uid());
begin
  if v_user is null or not exists (select 1 from public.oguri_owner_access where user_id = v_user) then
    raise exception 'Acesso não autorizado.' using errcode = '42501';
  end if;
  return v_user;
end $$;
revoke all on function public.oguri__steam_owner() from public, anon, authenticated;

-- Novo login: cancela um anterior que ainda não terminou.
create or replace function public.oguri_steam_login_start(p_account_name text, p_box text)
returns uuid language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__steam_owner(); v_id uuid;
begin
  p_account_name := btrim(coalesce(p_account_name, ''));
  if p_account_name !~ '^[A-Za-z0-9_]{3,64}$' then
    raise exception 'Usuário Steam inválido (letras, números e _).' using errcode = '22023';
  end if;
  if p_box is null or char_length(p_box) not between 40 and 4096 or p_box !~ '^[A-Za-z0-9+/=.]+$' then
    raise exception 'Dados de login inválidos.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(21470007, pg_catalog.hashtext(v_user::text));
  -- Freio: no máximo 10 tentativas por hora (a Steam bloqueia quem erra muito).
  if (select count(*) from public.oguri_steam_logins
       where owner_id = v_user and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Muitas tentativas na última hora; aguarde um pouco.' using errcode = '54000';
  end if;
  update public.oguri_steam_logins
     set status = 'cancelled', secret_box = null, guard_code = null,
         message = 'Substituído por um login mais novo.', updated_at = now()
   where owner_id = v_user and status in ('pending','working','needs_code');
  insert into public.oguri_steam_logins (owner_id, account_name, secret_box)
  values (v_user, p_account_name, p_box) returning id into v_id;
  return v_id;
end $$;

create or replace function public.oguri_steam_login_code(p_id uuid, p_code text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__steam_owner();
begin
  p_code := upper(btrim(coalesce(p_code, '')));
  if p_code !~ '^[A-Z0-9]{5}$' then
    raise exception 'O código do Steam Guard tem 5 letras ou números.' using errcode = '22023';
  end if;
  update public.oguri_steam_logins set guard_code = p_code, updated_at = now()
   where id = p_id and owner_id = v_user and status = 'needs_code';
  return found;
end $$;

create or replace function public.oguri_steam_login_cancel(p_id uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public.oguri__steam_owner();
begin
  update public.oguri_steam_logins
     set status = 'cancelled', secret_box = null, guard_code = null, message = 'Cancelado no painel.', updated_at = now()
   where id = p_id and owner_id = v_user and status in ('pending','working','needs_code');
  return found;
end $$;

revoke all on function public.oguri_steam_login_start(text, text) from public, anon;
revoke all on function public.oguri_steam_login_code(uuid, text) from public, anon;
revoke all on function public.oguri_steam_login_cancel(uuid) from public, anon;
grant execute on function public.oguri_steam_login_start(text, text) to authenticated;
grant execute on function public.oguri_steam_login_code(uuid, text) to authenticated;
grant execute on function public.oguri_steam_login_cancel(uuid) to authenticated;

commit;
