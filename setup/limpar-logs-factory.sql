-- Limpar logs da Factory pelo painel.
-- Cria a função oguri_clear_factory_logs(), chamada pelo botão "Limpar" da Factory.
--
-- O que ela faz (somente para o dono logado):
--   * apaga os lotes já encerrados (done, failed, discarded);
--   * esvazia o log (events) dos lotes interrompidos, que continuam na lista
--     porque pedem revisão;
--   * NUNCA mexe em lotes 'pending' ou 'running' (o worker usa esses).
-- Não toca em contas, no cofre nem em outras tabelas.
-- Retorna quantos lotes foram apagados.

CREATE OR REPLACE FUNCTION public.oguri_clear_factory_logs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := (SELECT auth.uid());
  removed integer;
BEGIN
  IF uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.oguri_owner_access a WHERE a.user_id = uid) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.oguri_factory_jobs
   WHERE owner_id = uid AND status IN ('done', 'failed', 'discarded');
  GET DIAGNOSTICS removed = ROW_COUNT;

  UPDATE public.oguri_factory_jobs
     SET events = '[]'::jsonb
   WHERE owner_id = uid AND status = 'interrupted';

  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.oguri_clear_factory_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.oguri_clear_factory_logs() TO authenticated;
