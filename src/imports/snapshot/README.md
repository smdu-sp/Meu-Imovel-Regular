# Snapshot editorial do Payload (MIR-013)

O snapshot transporta o conteúdo editorial já convertido no Payload. Ele inclui `pages` (versão publicada e último rascunho), `media`, `payload-folders`, `themes`, `header`, `footer`, `site-settings` e cópias dos arquivos de mídia. Não lê `old-wordpress/` e não exporta usuários, credenciais, logs de auditoria ou todo o histórico de versões.

Execute os comandos na raiz do projeto. Origem e destino devem usar o mesmo contrato editorial do Payload. O pacote não prepara o schema nem cria um administrador no destino.

## Pacote versionado e exportação

O pacote gerado em `.local/payload-snapshot/` pode acompanhar o código no Git. Inclua o diretório inteiro, inclusive `snapshot-manifest.json`, `data/` e `media/`:

```powershell
git add .local/payload-snapshot/
git status --short
```

O diretório `.local/payload-snapshot-state/` contém checkpoints específicos do banco de destino e continua ignorado. As mídias originais em `media/` também permanecem na origem.
Após revisar o pacote, faça commit e push dele junto com os scripts e a documentação do snapshot; `git add` sozinho não envia os arquivos ao repositório remoto.

Para gerar um pacote a partir de uma instância Payload populada, com `DATABASE_URI` e `PAYLOAD_SECRET` configurados:

```powershell
npm.cmd run snapshot:export -- --target-label mir-base-v1
```

O pacote é imutável: outra exportação para o mesmo diretório só retorna o pacote existente quando o conteúdo é idêntico. Se o conteúdo mudou, use `--output .local/payload-snapshot-v2` e passe esse caminho em `--input` nos comandos seguintes. Revise e versione o novo pacote antes de distribuí-lo.

## Verificação offline

```powershell
npm.cmd run snapshot:verify
npm.cmd run snapshot:restore -- --dry-run
```

Os dois comandos verificam manifesto, SHA-256 de todos os arquivos, caminhos, estrutura dos dados e referências, sem conectar ao banco. O `--input caminho/do/pacote` é opcional quando o pacote está em `.local/payload-snapshot/`. A verificação offline não prova que o banco de destino está pronto; essa checagem ocorre em `--apply`.

## Teste completo em um clone novo (PowerShell)

Após enviar o pacote e o código ao repositório, use um clone novo para confirmar que a restauração não depende de `old-wordpress/` nem das mídias da máquina de origem. Os comandos abaixo usam as credenciais padrão de `docker-compose.yml`. Se você as alterou, ajuste o usuário, a porta e a URL.

1. Prepare o projeto. Copie os exemplos somente no clone novo e substitua `PAYLOAD_SECRET` em `.env` por um segredo próprio do ambiente de teste:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   Copy-Item .env.development.local.example .env.development.local
   npm.cmd run snapshot:verify
   npm.cmd run snapshot:restore -- --dry-run
   ```

2. Crie um **banco de teste vazio** e aponte a sessão PowerShell para ele. Use outro nome se `mir_snapshot_test` já existir:

   ```powershell
   docker compose up -d --wait postgres
   docker compose exec -T postgres psql -U postgres -d postgres -c "CREATE DATABASE mir_snapshot_test;"
   $env:NODE_ENV = 'development'
   $env:DATABASE_URI = 'postgresql://postgres:postgres@localhost:5432/mir_snapshot_test'
   ```

3. Execute `npm.cmd run dev`, aguarde a sincronização do schema e encerre o servidor com `Ctrl+C`. Na mesma sessão PowerShell, crie o administrador local e consulte seu ID:

   ```powershell
   npm.cmd run seed:dev-admin
   docker compose exec -T postgres psql -U postgres -d mir_snapshot_test -c "SELECT id, email FROM users WHERE role = 'admin';"
   ```

4. Substitua `1` pelo ID retornado. Reexecute exatamente o mesmo comando para testar a idempotência:

   ```powershell
   npm.cmd run snapshot:restore -- --apply --actor-id 1 --target-label mir-test --state-dir .local/payload-snapshot-state/mir-test
   npm.cmd run snapshot:restore -- --apply --actor-id 1 --target-label mir-test --state-dir .local/payload-snapshot-state/mir-test
   ```

   A primeira execução deve retornar `completed: true`, `validation: "passed"` e as contagens importadas. A segunda deve retornar `noOp: true`. Depois, execute `npm.cmd run dev` e confira no Admin e no portal as páginas, versões publicadas e rascunhos, links, mídias, Header e Footer.

O banco deve estar sem conteúdo editorial nas quatro collections e nos três globals incluídos. Não reutilize o checkpoint de outro banco nem apague o estado para contornar conflitos. O estado identifica o banco e o hash do pacote; repetir o comando após uma interrupção retoma a restauração. Conteúdo editorial preexistente, alteração posterior em documento restaurado ou pacote diferente bloqueia a aplicação. Esta versão não oferece `--force`.

## Outros destinos

Em desenvolvimento local, `npm run dev` sincroniza o schema. Em homologação ou produção, prepare antes migrations estruturais completas e cadastre um administrador pela rotina institucional `seed:first-admin`. As migrations atualmente versionadas não formam um baseline completo do schema. O storage de mídia deve ser gravável e o `DATABASE_URI` deve apontar para o banco correto.

Para restaurar de outro caminho, acrescente `--input caminho/do/pacote`. O checkpoint padrão fica em `.local/payload-snapshot-state/`; `--state-dir` permite isolar tentativas. O relatório de `--apply` inclui `mode`, `completed`, `noOp`, `validation`, `pending`, contagens do pacote, documentos criados nesta execução (`createdThisRun`) e duração.
