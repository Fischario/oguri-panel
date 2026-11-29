# OGURI — Frontend GitHub Pages

Frontend público, com dados protegidos por Supabase Auth + RLS. O painel é somente monitoramento; não exibe as credenciais do jogo.

1. Repositório GitHub **público** exclusivo para o frontend (`oguri-panel`), obrigatório no GitHub Free. Mantenha o repositório do worker privado.
2. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY`. A publishable key é pública por definição.
3. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions**.
4. Faça push em `main`. O workflow configura o caminho `/oguri-panel/` automaticamente.
5. Em Supabase **Authentication → URL Configuration**, ajuste **Site URL** para `https://SEU_USUARIO.github.io/oguri-panel/`.

O código do site é público, mas o único usuário criado no Supabase é quem pode consultar o painel pela RLS. **Nunca** envie `sb_secret_`, `OGURI_VAULT_KEY` ou o manifesto v5 ao repositório.
