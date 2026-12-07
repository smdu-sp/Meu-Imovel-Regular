# Meu Imóvel Regular

Portal Meu Imóvel Regular, construído em Next.js e Payload CMS sobre uma base editorial reutilizável. A aplicação organiza conteúdo, orienta o público e encaminha para serviços oficiais; as regras de domínio são desenvolvidas apenas quando uma spec as autoriza.

A base CMS oferece Pages, Blocks, Media, navegação, preview, publicação, permissões, auditoria e documentação do Admin. Textos, links oficiais, identidade visual e regras específicas do portal pertencem ao CMS, a seeds revisáveis ou a specs próprias.

A fonte canonica das specs esta em [docs/specs/README.md](./docs/specs/README.md).

## Base editorial e escopo do portal

A base fornece:

- estrutura editorial com Payload CMS;
- composicao de paginas por Blocks controlados;
- rotas publicas geradas a partir de slugs do CMS;
- drafts, preview, live preview, publish e unpublish;
- biblioteca de midia com metadados editoriais;
- SEO editorial;
- navegacao configuravel;
- roles, permissoes e logs de auditoria;
- padrao de evolucao por specs.

A plataforma não deve:

- codificar conteudo institucional definitivo;
- acoplar regras de negocio de um dominio especifico aos componentes React;
- transformar o CMS em page builder irrestrito;
- armazenar CSS, SVG ou valores arbitrarios quando presets controlados resolvem;
- antecipar collections, blocks ou integracoes que nao tenham spec aprovada.

## Stack

- Next.js com App Router em `src/app`;
- Payload CMS integrado na mesma aplicacao;
- TypeScript;
- PostgreSQL para persistencia do Payload;
- Tailwind CSS com tokens centralizados;
- testes com `node --test` e `tsx`.

## Arquitetura

```text
CMS
-> conteudo configuravel

src/domain/
-> regras puras de negocio

src/lib/
-> integracoes e infraestrutura

src/components/
-> apresentacao

src/app/
-> composicao e rotas
```

Componentes React nao devem conter regras centrais de negocio ou elegibilidade. Sistemas externos devem possuir adapters ou clients proprios em `src/lib/`.

## Organizacao Das Specs

As specs ficam separadas por dominio funcional:

```text
docs/specs/
  00-project/
  01-cms-core/
  02-domain(staged)/
  03-design-system/
  04-cms-foundation-ii/
  05-cms-maturity-governance/
```

Use [docs/specs/README.md](./docs/specs/README.md) para navegar pela lista completa e [docs/specs/modelo-de-spec.md](./docs/specs/modelo-de-spec.md) como modelo para novas specs. As specs em `02-domain(staged)` estão preparadas para uma etapa futura; sua presença não indica implementação no código.

## Ordem De Trabalho

Cada spec e uma unidade de trabalho independente. Antes de implementar uma spec:

1. Leia o indice em [docs/specs/README.md](./docs/specs/README.md).
2. Leia a spec autorizada inteira.
3. Inspecione o estado atual do projeto.
4. Liste os arquivos que pretende alterar.
5. Implemente somente o escopo da spec.
6. Execute as validacoes aplicaveis.
7. Registre decisoes, desvios e o que nao foi implementado.

Nao antecipe funcionalidades de specs posteriores.

## Configuracao Do Ambiente

Os comandos abaixo usam PowerShell e devem ser executados na raiz do projeto. Copie os exemplos apenas se os arquivos de destino ainda nao existirem; caso contrario, ajuste as variaveis nos arquivos existentes.

### Configuracao base e API externa

Copie [`.env.example`](./.env.example) para `.env`:

```powershell
Copy-Item -LiteralPath .env.example -Destination .env
```

Preencha as variaveis:

| Variavel | Configuracao |
|---|---|
| `DATABASE_URI` | Conexao PostgreSQL usada pelo Payload, por exemplo `postgresql://postgres:postgres@localhost:5432/meu_imovel_regular`. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Banco e credenciais criados pelo Compose local. Defaults: `meu_imovel_regular`, `postgres` e `postgres`. |
| `POSTGRES_PORT` | Porta local publicada pelo Compose. Default: `5432`. |
| `PAYLOAD_SECRET` | Segredo aleatorio forte e exclusivo do ambiente; substitua o placeholder do exemplo. |
| `NEXT_PUBLIC_SERVER_URL` | URL do portal. Localmente: `http://localhost:3000`. |
| `LDAP_AUTH_MODE` | `external` para validar credenciais na API externa. |
| `LDAP_API_URL` | URL base real do servico LDAP, sem os caminhos dos endpoints. |

O PostgreSQL deve estar disponivel antes de iniciar a aplicacao ou executar seeds. Crie um banco dedicado e ajuste `DATABASE_URI` em `.env`. As credenciais do exemplo sao apenas para desenvolvimento local. Sem a variavel, o adapter usa a mesma URL local do exemplo.

Se o ambiente ainda usa `file:./payload.db`, atualize a variavel para a conexao PostgreSQL. A troca do adapter nao transfere os dados do SQLite. Consulte [Transicao para PostgreSQL](./docs/postgresql.md) para inicializacao, migracao de dados existentes e limites de validacao.

O dominio `ldap.example.test` e ficticio e precisa ser substituido para usar a API externa. No modo local descrito abaixo, essa API nao e consultada.

### PostgreSQL local com Docker Compose

Com Docker e Docker Compose instalados e o Docker em execucao, use
[`docker-compose.yml`](./docker-compose.yml) na raiz do projeto:

```bash
docker compose up -d --wait postgres
docker compose ps
```

O comando aguarda o healthcheck do PostgreSQL 17. O servico cria o banco
`meu_imovel_regular`, com usuario `postgres` e senha `postgres` por padrao, e publica
a porta `5432` apenas em `127.0.0.1`. As credenciais sao para desenvolvimento local.
Configure a aplicacao executada no host com:

```dotenv
DATABASE_URI=postgresql://postgres:postgres@localhost:5432/meu_imovel_regular
```

O Compose le `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` e `POSTGRES_PORT`
do `.env`, usando os defaults acima quando ausentes. Ele nao le
`.env.development.local`. Ao alterar essas variaveis, ajuste tambem `DATABASE_URI`;
a URL nao e recalculada automaticamente. Se a porta `5432` estiver ocupada, por
exemplo, defina `POSTGRES_PORT=5433` e use `localhost:5433` na URL. Senhas com
caracteres especiais precisam ser codificadas para URL em `DATABASE_URI`.

Com o banco saudavel, execute `npm run dev` para o Payload criar ou sincronizar
as tabelas em desenvolvimento. Depois, execute o seed de administrador descrito
abaixo. O Compose inicializa o PostgreSQL; o schema editorial e gerenciado pelo
Payload.

Para acompanhar os logs e encerrar os containers:

```bash
docker compose logs -f postgres
docker compose down
```

Os dados ficam no volume nomeado `postgres_data` do projeto e permanecem apos
`docker compose down`. O comando `docker compose down -v` apaga esse volume e
os dados locais. As variaveis de banco, usuario e senha so inicializam um volume
vazio; altera-las no `.env` nao modifica as credenciais de um banco ja criado.
Para bancos com dados, altere as credenciais no PostgreSQL e atualize a URL.

### Desenvolvimento sem API externa

Mantenha a configuracao base em `.env` e copie [`.env.development.local.example`](./.env.development.local.example) para `.env.development.local`:

```powershell
Copy-Item -LiteralPath .env.development.local.example -Destination .env.development.local
```

O exemplo configura uma unica credencial local:

```dotenv
LDAP_AUTH_MODE=mock
LDAP_DEV_LOGIN=dev.admin
LDAP_DEV_PASSWORD=dev-admin-local-only
```

Crie o administrador no banco de desenvolvimento e inicie o projeto:

```powershell
$env:NODE_ENV = 'development'
npm.cmd run seed:dev-admin
Remove-Item Env:NODE_ENV
npm.cmd run dev
```

```Linux
NODE_ENV=development npm run seed:dev-admin
npm run dev

ou

export NODE_ENV=development
npm run seed:dev-admin
unset NODE_ENV
npm run dev

```

Nesse fluxo:

- `$env:NODE_ENV = 'development'` define temporariamente o ambiente de desenvolvimento na sessao atual do PowerShell. Isso permite carregar `.env.development.local` e habilita o modo LDAP `mock`;
- `npm.cmd run seed:dev-admin` le `LDAP_DEV_LOGIN` e `LDAP_DEV_PASSWORD`, verifica o usuario no banco configurado e cria a conta com role `admin` quando ela ainda nao existe. Esse e o unico comando do bloco que pode alterar dados;
- `Remove-Item Env:NODE_ENV` remove a variavel temporaria para que ela nao afete outros comandos executados no mesmo terminal;
- `npm.cmd run dev` inicia o servidor de desenvolvimento. Se ele ja estava em execucao durante a criacao da conta ou uma alteracao no `.env.development.local`, reinicie-o.

Executar somente `npm.cmd run seed:dev-admin` funciona se `NODE_ENV` ja estiver definido como `development` na sessao. Caso contrario, execute as tres primeiras linhas do bloco. O seed nao inicia o servidor.

O seed cadastra o login configurado com email `dev.admin@example.test`, nome `Administrador local de desenvolvimento` e role `admin`. Ele funciona mesmo quando outras contas ja existem. Reexecutar para a mesma conta Admin nao duplica dados; conflitos de login, email ou perfil interrompem o seed sem sobrescrever contas.

Acesse `http://localhost:3000/admin` com o **login** `dev.admin` e a senha definida em `LDAP_DEV_PASSWORD`. O email e um dado do cadastro; o formulario usa o login. Autenticacao e consulta de perfil funcionam sem chamadas a API externa.

### Alterar a senha local

Edite `LDAP_DEV_PASSWORD` em `.env.development.local` e reinicie o servidor. Nao e necessario executar o seed novamente: a senha local nao e armazenada no banco. Alterar a senha nao encerra sessoes JWT ja abertas; saia da conta para testar um novo login.

### Voltar a autenticacao externa

Encerre a sessao local, defina `LDAP_AUTH_MODE=external` em `.env.development.local` (ou remova esse arquivo), configure `LDAP_API_URL` em `.env` e reinicie o servidor. A conta criada pelo seed permanece no banco; novos logins passam a exigir validacao externa.

No desenvolvimento, `.env.development.local` tem precedencia sobre `.env`. O modo `mock` exige `NODE_ENV=development` e e rejeitado fora desse ambiente. Nao fixe NODE_ENV nos arquivos de exemplo; o Next.js seleciona development em `next dev` e production em build/start quando a variavel nao esta definida no terminal. O build normal nao carrega `.env.development.local`.

Os dois arquivos `.example` podem ser versionados. `.env` e `.env.development.local` continuam ignorados pelo Git. Consulte [Autenticacao LDAP em desenvolvimento](./docs/cms/ldap-development.md) para detalhes do fluxo e das validacoes.

## Comandos

```bash
npm.cmd run dev
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run seed:editorial
# Importação completa do WordPress para o Payload (consulte src/imports/README.md)
npm run import:wordpress:all -- --dry-run
npm run import:wordpress:all -- --apply --actor-id 1 --target-label mir-local
# Pacote editorial portátil (consulte src/imports/snapshot/README.md)
npm.cmd run snapshot:verify
npm.cmd run snapshot:restore -- --dry-run
```

O pacote `.local/payload-snapshot/` pode ser versionado junto com o código e inclui cópias das mídias. Em um clone novo, use um banco PostgreSQL vazio, prepare o schema de desenvolvimento, cadastre um Admin local e execute `snapshot:restore -- --apply`. O destino não precisa do dump nem dos uploads de `old-wordpress/`. Os checkpoints em `.local/payload-snapshot-state/` continuam fora do Git.

### Testar a restauração do snapshot (PowerShell)

Em um clone novo que contenha `.local/payload-snapshot/`, prepare as dependências e os arquivos de ambiente. Substitua `PAYLOAD_SECRET` em `.env` por um segredo do ambiente de teste:

```powershell
npm ci
Copy-Item .env.example .env
Copy-Item .env.development.local.example .env.development.local
npm.cmd run snapshot:verify
npm.cmd run snapshot:restore -- --dry-run
```

Crie um banco vazio. Os comandos abaixo usam o usuário, a senha e a porta padrão do `docker-compose.yml`; ajuste-os se sua configuração for diferente. Se o banco `mir_snapshot_test` já existir, escolha outro nome para manter o teste isolado:

```powershell
docker compose up -d --wait postgres
docker compose exec -T postgres psql -U postgres -d postgres -c "CREATE DATABASE mir_snapshot_test;"
$env:NODE_ENV = 'development'
$env:DATABASE_URI = 'postgresql://postgres:postgres@localhost:5432/mir_snapshot_test'
```

Execute `npm.cmd run dev` nessa mesma sessão, aguarde a sincronização do schema e encerre o servidor com `Ctrl+C`. Depois, crie o administrador local e consulte seu ID:

```powershell
npm.cmd run seed:dev-admin
docker compose exec -T postgres psql -U postgres -d mir_snapshot_test -c "SELECT id, email FROM users WHERE role = 'admin';"
```

Troque `1` pelo ID encontrado e execute o comando duas vezes. A primeira execução deve retornar `completed: true`; a segunda, `noOp: true`:

```powershell
npm.cmd run snapshot:restore -- --apply --actor-id 1 --target-label mir-test --state-dir .local/payload-snapshot-state/mir-test
npm.cmd run snapshot:restore -- --apply --actor-id 1 --target-label mir-test --state-dir .local/payload-snapshot-state/mir-test
```

Por fim, rode `npm.cmd run dev` e confira as páginas, imagens, Header e Footer no portal e no Admin. O [guia do snapshot editorial](./src/imports/snapshot/README.md) explica como usar outro pacote, retomar uma execução interrompida e interpretar conflitos.

### Sincronização do Import Map (Admin UI)

No Payload CMS 3.x com Next.js App Router, componentes de interface do Admin (custom views, botões personalizados, color pickers e plugins client do RichText como tabelas e barra de ferramentas fixa) precisam estar mapeados em `src/app/(payload)/admin/importMap.js`.

Se um novo componente, botão ou plugin do editor não aparecer no Admin ou ocorrerem inconsistências no painel:

```powershell
# 1. Regenerar o importMap com ambiente de desenvolvimento
$env:NODE_ENV = 'development'
npx payload generate:importmap
Remove-Item Env:NODE_ENV

# 2. Reiniciar o servidor de desenvolvimento
npm.cmd run dev
```

No navegador, execute um recarregamento forçado (**Hard Refresh**: `Ctrl + F5` ou `Ctrl + Shift + R`) para baixar os bundles atualizados.

No ambiente Windows, `npm` via PowerShell pode ser bloqueado por Execution Policy. Use `npm.cmd`.

Tambem ha uma falha ambiental conhecida do `tsx`/Node em `os.userInfo()` neste ambiente. Quando o script normal de testes falhar antes das assertions, a suite pode ser validada com:

```bash
node --import "data:text/javascript,import os from 'node:os'; os.userInfo = () => ({ username: 'x572704' });" --import tsx --test src/**/*.test.ts
```

## Rotas Locais

Para testar o Admin sem consultar a API LDAP, use o [modo local e o seed de administrador](docs/cms/ldap-development.md).

- Frontend: `http://localhost:3000`
- Payload Admin: `http://localhost:3000/admin`

## Definition Of Done

Uma spec so deve ser considerada concluida quando:

- o codigo corresponde ao escopo;
- nenhuma funcionalidade da proxima spec foi introduzida;
- lint passa;
- typecheck passa;
- testes aplicaveis passam;
- build passa quando aplicavel;
- fluxo relevante foi validado localmente ou a pendencia foi registrada;
- decisoes nao previstas foram documentadas;
- o que nao foi implementado foi declarado.

## Principio De Evolucao

Ao surgir uma necessidade nova, classifique nesta ordem:

| Pergunta | Implementacao preferencial |
|---|---|
| E conteudo? | Campo no CMS. |
| E uma variacao visual conhecida? | Variante de Block. |
| E um novo padrao visual? | Novo Block. |
| E regra de negocio? | `src/domain/`. |
| E integracao? | `src/lib/`. |
| E apenas composicao? | `src/app/` ou componente. |

Essa regra preserva a base como CMS editorial controlado e impede que o frontend acumule regra de negocio.

## Conteudo E Configuracao

Nao codifique diretamente em componentes valores sujeitos a alteracao, incluindo:

- datas;
- taxas;
- valores;
- links oficiais;
- contatos;
- parametros legais;
- documentos oficiais;
- identidade visual especifica de um cliente ou programa.

Esses valores devem entrar por CMS, globals, seed revisavel, variaveis de ambiente ou spec de dominio.

## Reuso Em Novos Projetos

Para adaptar esta base:

1. Defina o dominio do novo portal em specs proprias.
2. Revise seeds, globals, textos editoriais e identidade visual.
3. Mantenha regras de negocio fora de React.
4. Use adapters em `src/lib/` para sistemas externos.
5. Atualize este README apenas com informacoes da base; documentacao especifica do projeto deve ficar em `docs/` ou nas specs correspondentes.
