-- OGURI v3.6.3: execução única no SQL Editor do projeto já utilizado.
-- Corrige o "new row violates row-level security policy" no botão Reiniciar.
-- NÃO desativa RLS, NÃO expõe chaves, NÃO modifica ou apaga contas/históricos.
-- Estas funções só aceitam o usuário autenticado presente em oguri_owner_access.
-- O worker continua a ler a fila original oguri_panel_commands, sem alterações.

BEGIN;

-- Compatibilidade com instalações antigas cujo CHECK autoriza apenas
-- clear_history. Amplia SOMENTE a restrição conhecida de "kind", mantendo
-- todos os valores que ela já autorizava. Não altera outras restrições.
DO $oguri_migration$
DECLARE
  v_kind_condition text;
BEGIN
  SELECT pg_catalog.pg_get_expr(c.conbin, c.conrelid)
    INTO v_kind_condition
  FROM pg_catalog.pg_constraint AS c
  JOIN pg_catalog.pg_attribute AS a
    ON a.attrelid = c.conrelid AND a.attname = 'kind'
  WHERE c.conrelid = 'public.oguri_panel_commands'::pg_catalog.regclass
    AND c.conname = 'oguri_panel_commands_kind_check'
    AND c.contype = 'c'
    AND c.conkey = ARRAY[a.attnum]::smallint[];

  IF v_kind_condition IS NOT NULL
     AND pg_catalog.strpos(v_kind_condition, 'restart_dailies') = 0 THEN
    ALTER TABLE public.oguri_panel_commands
      DROP CONSTRAINT oguri_panel_commands_kind_check;
    EXECUTE pg_catalog.format(
      'ALTER TABLE public.oguri_panel_commands ADD CONSTRAINT oguri_panel_commands_kind_check CHECK ((%s) OR (kind = %L))',
      v_kind_condition, 'restart_dailies'
    );
  END IF;
END;
$oguri_migration$;

-- O comando é enfileirado por uma função estritamente limitada, sem abrir
-- permissões genéricas de escrita na tabela para o navegador.
CREATE OR REPLACE FUNCTION public.oguri_request_dailies_restart()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $oguri$
DECLARE
  v_user uuid := (SELECT auth.uid());
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.oguri_owner_access AS a
    WHERE a.user_id = v_user
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado ao OGURI.' USING ERRCODE = '42501';
  END IF;

  -- Evita dois comandos simultâneos, mesmo quando abertos em abas diferentes.
  PERFORM pg_catalog.pg_advisory_xact_lock(21470003, pg_catalog.hashtext(v_user::text));

  IF NOT EXISTS (
    SELECT 1 FROM public.oguri_panel_commands AS c
    WHERE c.owner_id = v_user AND c.kind = 'restart_dailies' AND c.status = 'pending'
  ) THEN
    INSERT INTO public.oguri_panel_commands (owner_id, kind, status)
    VALUES (v_user, 'restart_dailies', 'pending');
  END IF;

  RETURN true;
END;
$oguri$;

-- Permite verificar se o último clique ainda está na fila, sem liberar
-- SELECT diretamente sobre comandos de outros usuários.
CREATE OR REPLACE FUNCTION public.oguri_dailies_restart_pending()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $oguri$
DECLARE
  v_user uuid := (SELECT auth.uid());
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.oguri_owner_access AS a
    WHERE a.user_id = v_user
  ) THEN
    RAISE EXCEPTION 'Acesso não autorizado ao OGURI.' USING ERRCODE = '42501';
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.oguri_panel_commands AS c
    WHERE c.owner_id = v_user AND c.kind = 'restart_dailies' AND c.status = 'pending'
  );
END;
$oguri$;

-- PostgreSQL concede EXECUTE a PUBLIC por padrão em funções novas.
-- Removemos esse acesso, liberando apenas usuários que fizeram login.
REVOKE ALL ON FUNCTION public.oguri_request_dailies_restart() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.oguri_dailies_restart_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.oguri_request_dailies_restart() TO authenticated;
GRANT EXECUTE ON FUNCTION public.oguri_dailies_restart_pending() TO authenticated;

COMMIT;

-- A restrição antiga de kind, quando corresponde ao nome/formato conhecido,
-- é ampliada sem apagar valores pré-existentes. Qualquer outra restrição fica
-- intacta, devendo ser analisada antes de modificações futuras.
