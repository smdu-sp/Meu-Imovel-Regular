---
spec: MIR-013
title: Snapshot e Restauração de Conteúdo Traduzido (Portabilidade de Ambiente)
status: implemented
date: 2026-12-04
---

# MIR-013 — Snapshot e Restauração de Conteúdo Traduzido (Portabilidade de Ambiente)

## 1. Resultado esperado

Definir a especificação técnica para exportação (`snapshot`) e restauração (`restore`) do estado editorial já traduzido no Payload CMS (páginas, blocos, globals, pastas e mídias), desacoplando a execução da aplicação em novas máquinas ou ambientes de teste da presença do dump SQL e dos arquivos de uploads do WordPress legado (`old-wordpress/`).

O mecanismo deve permitir que, uma vez executada a pipeline de importação e tradução em uma instância origem, seja gerado um pacote portátil e determinístico contendo os dados já convertidos para o schema do Payload e seus respectivos assets de mídia, possibilitando remontar o ambiente editorial em outra instalação PostgreSQL de forma idempotente e auditável. Os arquivos locais usados pela instância origem podem permanecer no lugar; o pacote contém cópias independentes das mídias necessárias à restauração.

## 2. Referências e precedência

- [MIR-001 — Importador editorial da Home](./mir-001-importador-home.md): arquitetura do runner e manifesto.
- [MIR-011 — Importador do Cabeçalho](./mir-011-importador-header.md): convenções para Globals e pastas compartilhadas de identidade.
- [MIR-012 — Importador editorial do Rodapé](./mir-012-importador-footer.md): exemplo de tradução de blocks/globals, hashing SHA-256 de mídias e checkpoints no manifesto `.local/wordpress-import/`.
- [Guardrails do Projeto](../../../AGENTS.md):
  - Separação entre pipeline de migração de legado (ETL único) e operação padrão da aplicação Payload CMS.
  - Nenhum dado sensível ou dump bruto do legado deve ser exigido como dependência obrigatória para subir ambientes locais ou de homologação.

## 3. Escopo

- Exportação do estado editorial já traduzido e persistido no Payload CMS para um pacote de snapshot estruturado:
  - Collections editoriais `pages`, `media`, `payload-folders` e `themes`;
  - Globals `header`, `footer` e `site-settings`;
  - Estado publicado e rascunho mais recente de cada página, quando existirem, sem exigir todo o histórico de versões;
  - Arquivos físicos dos documentos da collection `media`, inclusive mídias derivadas, copiados do storage local;
  - Metadados de integridade (hashes SHA-256, contagem de registros e compatibilidade de schema/migrations).
- Restauração portátil desse pacote em outra máquina com PostgreSQL e schema preparado, sem conteúdo editorial preexistente; o usuário administrador executor pode já existir.
- Preservação de referências entre pastas, mídias (`parentMedia` inclusive), temas, páginas, blocos e globals.
- Validação offline (`--dry-run`) da integridade do pacote antes da escrita no banco destino.
- Execução idempotente com checkpoint local: repetir um snapshot já restaurado é no-op; conteúdo preexistente não gerenciado ou incompatível bloqueia a aplicação. Esta versão não oferece `--force`.

Fora do escopo: reexecução de parsers do Live Composer (`dslc_code`), leitura de `old-wordpress/` durante a restauração, migração de usuários e credenciais, exportação de `audit-logs`, histórico completo de versões, restauração em SQLite e sobrescrita forçada de conteúdo existente.

## 4. Estrutura proposta

```text
src/imports/snapshot/
  export.ts                    # leitura via Local API / dump controlado e empacotamento
  restore.ts                   # validação de integridade, upload de mídias e carga ordenada
  manifest.ts                  # geração e verificação de checksums SHA-256 e versão de schema
  run.ts                       # CLI unificada para export, verify e restore

.local/payload-snapshot/       # diretório padrão do pacote portátil (versionável no repositório)
  snapshot-manifest.json       # inventário, hashes SHA-256, timestamp e compatibilidade de schema
  data/
    folders.json               # hierarquia de payload-folders
    media.json                 # metadados dos documentos de mídia
    themes.json                # temas alternativos
    globals.json               # header, footer e site-settings
    pages.json                 # conteúdo publicado e último rascunho, com blocks traduzidos
  media/                       # cópia organizada dos arquivos físicos referenciados em media.json

.local/payload-snapshot-state/ # checkpoint operacional da restauração no destino
  restore-state.json           # hash do pacote e mapas de IDs já aplicados
```

O `package.json` expõe scripts dedicados (`snapshot:export`, `snapshot:verify`, `snapshot:restore`), independentes de `import:wordpress`.

## 5. Entrada e extração

- **Fonte da exportação (`export`)**: Instância Payload CMS já populada, seja pelos importadores `MIR-001` a `MIR-012` ou por edição posterior, com PostgreSQL e arquivos de mídia locais acessíveis.
- **Fonte da restauração (`restore`)**: Pacote portátil `.local/payload-snapshot/` (ou arquivo compactado `.tar.gz` / `.zip` extraído no destino), contendo `snapshot-manifest.json`, `data/*.json` e `media/*`.
- **Pré-requisito estrutural**: O PostgreSQL de destino deve ter schema físico e contrato de collections, fields e relationships compatíveis com a origem, além de um usuário administrador executor cadastrado. O pacote registra um fingerprint do contrato e os identificadores das migrations aplicadas, quando houver; o restore também verifica a estrutura real do banco antes de gravar. No fluxo local atual, `npm run dev` cria/sincroniza o schema. Para homologação ou produção, é necessário antes disponibilizar migrations estruturais completas para o schema atual; as migrations hoje versionadas são ajustes pontuais e não constituem esse baseline.
- **Ciclo de vida do pacote**: Os arquivos originais em `media/` e os arquivos de trabalho em `.local/` podem permanecer na origem. O diretório `.local/payload-snapshot/` pode ser versionado com o projeto; também pode ser copiado como artifact ou arquivo compactado. O destino não depende dos caminhos originais da máquina de origem.

## 6. Contrato dos comandos

```bash
# 1. Na máquina origem (após concluir a migração do WordPress):
npm run snapshot:export -- --target-label mir-base-v1
git add .local/payload-snapshot/

# 2. Em um clone novo, antes de conectar ao banco:
npm run snapshot:verify
npm run snapshot:restore -- --dry-run

# 3. Em desenvolvimento, preparar um PostgreSQL vazio e sincronizar o schema com npm run dev.
# Depois de encerrar o servidor, cadastrar o administrador com LDAP_AUTH_MODE=mock:
npm run seed:dev-admin
# Substituir 1 pelo ID real do administrador executor e usar o mesmo state-dir na reexecução:
npm run snapshot:restore -- --apply --actor-id 1 --target-label mir-test --state-dir .local/payload-snapshot-state/mir-test
```

O [guia operacional do snapshot](../../../src/imports/snapshot/README.md) detalha a preparação do clone, os comandos PowerShell para criar um banco de teste, consultar o ID do Admin, conferir `noOp: true` na reexecução e fazer a revisão visual. Fora do ambiente local mock, aplique as migrations estruturais completas e cadastre o administrador pela rotina institucional `seed:first-admin` antes de `--apply`. O pacote não inclui usuários da origem. O `--dry-run` pode ser executado antes de preparar o banco, pois lê apenas o pacote.

`npm run snapshot:verify` executa a mesma verificação offline do pacote usada por `snapshot:restore -- --dry-run`.

### Exportação (`snapshot:export`)
1. Consulta via Local API (`depth: 0`) `payload-folders`, `media`, `themes`, `pages` e os globals `header`, `footer` e `site-settings`. Para páginas, lê separadamente a versão publicada e o rascunho mais recente quando existirem.
2. Serializa somente campos editoriais e relacionamentos necessários à restauração, em ordem estável. IDs da origem servem como chaves de remapeamento; dados de autenticação não entram no pacote.
3. Copia os binários dos documentos de mídia do storage da instância para `.local/payload-snapshot/media/`, calculando SHA-256 de cada arquivo. Os arquivos originais permanecem no lugar.
4. Gera `snapshot-manifest.json` com fingerprint do contrato editorial, migrations aplicadas quando houver, contagens e hashes de todos os JSONs e binários.

### Simulação de Restauração (`snapshot:restore --dry-run`)
Validação offline sem conexão com o banco de dados. Verifica a presença e o SHA-256 de todos os arquivos do pacote, a forma dos dados e as referências cruzadas entre pastas, mídias, temas, páginas e globals. Confirma que cada documento `media` possui seu binário em `.local/payload-snapshot/media/` e rejeita caminhos que escapem do pacote.

### Aplicação (`snapshot:restore --apply`)
1. Repete a verificação offline e executa preflight do PostgreSQL: schema físico e contrato editorial compatíveis, usuário executor administrador e ausência de conteúdo editorial preexistente incompatível.
2. Restaura `payload-folders` de pai para filho e registra `folderIdMap`.
3. Faz upload dos arquivos em `media`, preserva seus metadados editoriais e registra `mediaIdMap`; em segunda passada, resolve `parentMedia`.
4. Cria `themes` e registra `themeIdMap`.
5. Cria a identidade das `pages` e registra `pageIdMap`; em segunda passada, grava blocos, referências de mídia e páginas e os estados publicado/rascunho exportados.
6. Atualiza os globals `header`, `footer` e `site-settings` depois de resolver IDs de mídias, temas e páginas. As escritas via Local API mantêm os hooks de revalidação.
7. Registra checkpoints após operações confirmadas em `.local/payload-snapshot-state/restore-state.json` para retomada segura e reexecução sem duplicações.

## 7. Mapeamento e resolução de dependências na restauração

| Ordem | Entidade Payload | Dependências | Estratégia de Resolução de IDs |
| --- | --- | --- | --- |
| 1 | `payload-folders` | Hierarquia interna (`parent`) | Ordenação topológica por profundidade; gera mapa `folderIdMap[origem] = destino`. |
| 2 | `media` | `folder` | Upload via Local API com o binário do pacote; gera `mediaIdMap`. |
| 3 | `media.parentMedia` | `media` | Atualiza a relação entre mídia derivada e original depois de criar todos os documentos. |
| 4 | `themes` | Nenhuma relação externa | Cria os temas e gera `themeIdMap`. |
| 5 | Identidade das `pages` | Título, slug e status editorial | Cria documentos mínimos para obter `pageIdMap` antes de resolver links entre páginas. |
| 6 | Conteúdo das `pages` | `media`, `pages` e `themes`, se referenciados pelos blocks | Atualiza a árvore de blocks com IDs remapeados e recompõe os estados publicado e rascunho mais recente. |
| 7 | `globals` (`header`, `footer`, `site-settings`) | `media`, `pages`, `themes` | Atualiza logos, navegação do header e tema ativo somente depois dos respectivos mapas de IDs. |

O `header` possui relacionamentos com `pages` e `site-settings.activeTheme` aponta para `themes`; por isso, os globals não podem anteceder a criação dessas entidades. Caso a origem vincule o header a páginas ainda em rascunho, a restauração deve usar um contexto confiável equivalente ao já empregado pelo importador, sem relaxar as regras do editor.

## 8. Mídias e pastas

- **Origem no pacote**: `.local/payload-snapshot/media/`, com uma cópia de cada arquivo físico ligado aos documentos exportados da collection `media`, inclusive derivados; caminhos relativos são registrados e validados no manifesto.
- **Destino no Payload**: Arquivos enviados pela Local API e estrutura lógica de `payload-folders` recriada conforme os dados exportados, incluindo as pastas `MIR/...` quando existirem.
- **Arquivos locais da origem**: Permanecem disponíveis para a instância atual; a exportação não os move nem os remove.

| Artefato | Formato | Validação de Integridade | Papel |
| --- | --- | --- | --- |
| `snapshot-manifest.json` | JSON UTF-8 | Assinatura de hashes de todos os arquivos | Índice mestre e trava de compatibilidade de schema |
| `data/*.json` | JSON UTF-8 ordenado por `id` | SHA-256 registrado no manifesto | Carga editorial serializada |
| `media/*` | Binários armazenados pelo Payload (`png`, `jpg`, `pdf`, `svg` e demais tipos aceitos pela collection) | SHA-256 registrado no manifesto | Cópias físicas reenviadas via Local API |

## 9. Manifesto, identidade e conflitos

- O arquivo `snapshot-manifest.json` registra:
  - Versão do formato do pacote, `schemaFingerprint` do contrato editorial e lista de migrations aplicadas quando houver;
  - `sourceLabel`, data de geração e contagens por entidade;
  - `checksums`: mapa de caminho relativo -> SHA-256 para cada arquivo em `data/` e `media/`;
  - `manifestHash` derivado do `schemaFingerprint` e dos checksums do conteúdo, independente do caminho local de armazenamento e da data de geração.
- **Proteção contra sobrescrita**:
  - O destino padrão é um PostgreSQL migrado sem conteúdo editorial, mas com um administrador executor. Documentos editoriais preexistentes ou globals alterados sem checkpoint correspondente ao mesmo pacote causam erro de conflito antes da primeira escrita.
  - Uma restauração completa com o mesmo `manifestHash` no mesmo destino é reconhecida como no-op. Uma execução interrompida só pode retomar após conferir checkpoints e registros já gravados.
  - Não há `--force` nesta versão. Uma restauração de conteúdo diferente exige outro banco limpo ou procedimento de substituição especificado separadamente.

## 10. Escrita, falhas e auditoria

- Todas as escritas via Local API usam uma requisição autenticada com o usuário executor (`req.user`) e preservam os hooks de revalidação do site (`revalidateSiteShellGlobal` e revalidação de páginas). Efeitos externos desnecessários devem ser evitados sem suprimir esses hooks.
- Em caso de falha de integridade (hash divergente ou arquivo de mídia ausente no pacote), a execução é interrompida na fase de preflight antes de qualquer gravação no banco.
- Cada operação confirmada atualiza um checkpoint local; estado incerto após falha de escrita ou commit exige reconciliação antes de repetir, para não duplicar documentos.
- Ao final da execução `--apply`, é emitido um relatório resumido (registros criados, mídias importadas, tempo total, status de validação e eventuais itens pendentes).

## 11. Arquivos previstos e impacto persistido

| Arquivo / Coleção / Global | Impacto | Migração de schema necessária? |
| --- | --- | --- |
| `src/imports/snapshot/export.ts` | Exportação do estado editorial traduzido para JSON + mídias | Não |
| `src/imports/snapshot/restore.ts` | Restauração ordenada e remapeamento de IDs via Local API | Não |
| `src/imports/snapshot/manifest.ts` | Geração e verificação de integridade SHA-256 | Não |
| `src/imports/snapshot/run.ts` | CLI para `export`, `verify` e `restore` | Não |
| `package.json` | Adição dos scripts `snapshot:export`, `snapshot:verify` e `snapshot:restore` | Não |
| `.gitignore` | Manter apenas checkpoints `.local/payload-snapshot-state/` ignorados; permitir versionar o pacote `.local/payload-snapshot/` | Não |

O impacto persistido da restauração limita-se a `pages`, `media`, `payload-folders`, `themes`, `header`, `footer` e `site-settings`, além dos registros de auditoria produzidos pelos hooks existentes. A funcionalidade não altera o schema do Payload nem importa `users` ou `audit-logs` da origem. O preparo de um ambiente não local controlado ainda depende de migrations estruturais completas para o schema atual, a serem tratadas separadamente.

## 12. Validação e critérios de aceite

- [x] `npm run snapshot:export` gera um pacote completo e verificável com `folders`, `media`, `themes`, `pages`, os três globals e os binários das mídias, sem remover arquivos da origem.
- [x] `npm run snapshot:restore -- --dry-run` valida todos os hashes, caminhos e relacionamentos sem conexão com o banco de dados.
- [ ] Em outra máquina com PostgreSQL preparado pelo fluxo de desenvolvimento atual, administrador executor cadastrado e sem `old-wordpress/` nem conteúdo editorial preexistente, `snapshot:restore -- --apply` remonta páginas, blocks, temas, globals, pastas e mídias. Em ambiente controlado, o mesmo teste exige antes as migrations estruturais completas.
- [x] A versão publicada e o último rascunho de cada página, quando ambos existirem, são preservados; links internos, logos, `parentMedia` e tema ativo apontam para os novos IDs corretos.
- [x] Tentativa de aplicar em banco com conteúdo editorial incompatível é bloqueada antes de qualquer escrita, com mensagem clara de conflito.
- [x] Reexecução do mesmo snapshot completo é no-op; execução interrompida retoma de checkpoints verificados sem duplicar páginas ou mídias.
- [ ] Comparação visual das páginas e do site shell em origem e destino confirma o mesmo conteúdo e os mesmos assets.

## 13. Registro desta especificação

- Decisões: separar `import:wordpress` de `snapshot:restore`; usar pacote estruturado e cópias de mídia sem apagar os arquivos locais existentes; restaurar o conteúdo editorial do schema atual em PostgreSQL compatível; remapear IDs na ordem `folders -> media -> themes -> pages -> globals`, com segundas passadas para relações internas; verificar SHA-256 antes de qualquer escrita; rejeitar conteúdo preexistente incompatível, sem `--force` nesta versão.

## 14. Registro de implementação (2026-12-04)

- Implementado em `src/imports/snapshot/`, com CLI, manifesto, verificação offline, remapeamento de relações, restauração e checkpoint. Os três scripts do `package.json` não dependem de `import:wordpress`.
- Sem mudanças nos schemas de collections, blocks, globals, media ou users. Não foi necessária migration de dados persistidos.
- O pacote padrão gerado a partir do banco editorial local contém 31 pastas, 57 mídias, 10 páginas, 0 temas e 2 globals inicializados. A ausência de tema e do terceiro global reflete o estado da origem, não uma exclusão do formato.
- Em bancos temporários locais com IDs de destino deslocados, a restauração preservou página publicada e rascunho, `parentMedia`, link de navegação para página e tema ativo. Reexecução retornou no-op; simulação de interrupção retomou sem duplicar; tentativa em destino populado foi recusada.
- Validações executadas: `npm run typecheck`, `npx eslint src/imports/snapshot`, `node --test --experimental-strip-types src/imports/snapshot/snapshot.test.ts`, `npm run snapshot:export -- --target-label mir-base-v1`, `npm run snapshot:verify`, `npm run snapshot:restore -- --dry-run` e restaurações locais em dois bancos temporários. Os comandos offline foram repetidos com `DATABASE_URI` apontando para host inexistente.
- Desvios e limites: o preparo de schema em ambiente controlado permanece dependente de migrations estruturais completas; não houve teste em outra máquina nem comparação visual automatizada. Esses dois critérios seguem abertos acima.
- Atualização operacional: o pacote `.local/payload-snapshot/` saiu do `.gitignore` para acompanhar o código no Git. O checkpoint `.local/payload-snapshot-state/` continua ignorado. O procedimento de teste em clone novo está no guia operacional vinculado acima.
