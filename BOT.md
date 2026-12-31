# Ligar o bot do Discord (grátis)

O código está em `bot/worker.js` e roda no Cloudflare Workers.

1. **Discord** (https://discord.com/developers/applications): New Application. Copie a **Public Key**. Em **Bot > Reset Token**, copie o token.
2. **Firebase**: Configurações do projeto > Contas de serviço > **Gerar nova chave privada** (baixa um arquivo .json).
3. **Cloudflare** (https://dash.cloudflare.com): Workers e Pages > criar Worker > Implantar > Editar código. Apague tudo, cole `bot/worker.js` e implante.
4. No Worker, em **Configurações > Variáveis e segredos**, crie três segredos:
   - `DISCORD_PUBLIC_KEY`
   - `DISCORD_TOKEN`
   - `FIREBASE_SERVICE_ACCOUNT` (o conteúdo inteiro do .json)
5. Em **Configurações > Gatilhos > Cron**, adicione `* * * * *` (avisos e ranking automáticos).
6. Abra `https://SEU-BOT.workers.dev/registrar`. Ele registra os comandos e mostra o link de convite.
7. No Discord Developers, em **General Information > Interactions Endpoint URL**, cole o endereço do Worker e salve.
8. No servidor, use `/configurar` para escolher os canais.

Nunca coloque o token nem o .json no GitHub.
