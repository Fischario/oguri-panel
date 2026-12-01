-- Aplicar SOMENTE se a tabela já existente rejeitar kind='restart_dailies'
-- com violação de CHECK. Não altera dados ou as regras de propriedade/RLS.
-- Caso kind seja um enum ou a política RLS restrinja especificamente o tipo,
-- adapte o schema existente com cautela; NÃO desative RLS.
BEGIN;
ALTER TABLE public.oguri_panel_commands
  DROP CONSTRAINT IF EXISTS oguri_panel_commands_kind_check;
ALTER TABLE public.oguri_panel_commands
  ADD CONSTRAINT oguri_panel_commands_kind_check
  CHECK (kind IN ('clear_history', 'restart_dailies'));
COMMIT;
