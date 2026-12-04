---
spec: MIR-013
title: Snapshot e Restauração de Conteúdo Traduzido (Portabilidade de Ambiente)
status: draft
date: 2026-12-04
---

# MIR-013 — Snapshot e Restauração de Conteúdo Traduzido (Portabilidade de Ambiente)

## 1. Resultado esperado

Definir a especificação técnica para exportação (`snapshot`) e restauração (`restore`) do estado editorial já traduzido no Payload CMS (páginas, blocos, globals, pastas e mídias), desacoplando a execução da aplicação em novas máquinas ou ambientes de teste da presença do dump SQL e dos arquivos de uploads do WordPress legado (`old-wordpress/`).

O mecanismo deve permitir que, uma vez executada a pipeline de importação e tradução em uma instância origem, seja gerado um pacote portátil e determinístico contendo os dados já convertidos para o schema do Payload e seus respectivos assets de mídia, possibilitando remontar o ambiente completo em qualquer máquina de forma idempotente e auditável.

## 2. Referências e precedência

- [MIR-001 — Importador editorial da Home](./mir-001-importador-home.md): arquitetura do runner e manifesto.
- [MIR-011 — Importador do Cabeçalho](./mir-011-importador-header.md): convenções para Globals e pastas compartilhadas de identidade.
- [MIR-012 — Importador editorial do Rodapé](./mir-012-importador-footer.md): exemplo de tradução de blocks/globals, hashing SHA-256 de mídias e checkpoints no manifesto `.local/wordpress-import/`.
- [Guardrails do Projeto](../../../AGENTS.md):
  - Separação entre pipeline de migração de legado (ETL único) e operação padrão da aplicação Payload CMS.
  - Nenhum dado sensível ou dump bruto do legado deve ser exigido como dependência obrigatória para subir ambientes locais ou de homologação.

## 3. Escopo

- Exportação do estado editorial já traduzido e persistido no Payload CMS para um pacote de snapshot estruturado:
  - Collections editoriais (`pages`, `media`, `payload-folders` e demais collections de conteúdo);
  - Globals institucionais (`header`, `footer` e configurações de navegação);
  - Arquivos físicos de mídia já processados e organizados nas pastas do Payload (`MIR/...`);
  - Metadados de integridade (hashes SHA-256, contagem de registros, versão do schema/migrations).
- Restauração portátil desse pacote em qualquer máquina limpa após a aplicação das migrations estruturais do Payload (`payload migrate`).
- Preservação de referências internas entre páginas, blocos (`blocks`), mídias (`upload`) e hierarquia de pastas (`payload-folders`).
- Validação offline (`--dry-run`) da integridade do pacote antes da escrita no banco destino.
- Execução idempotente e proteção contra sobrescrita acidental em instâncias já populadas (`--force` explícito quando necessário).

Fora do escopo: reexecução de parsers do Live Composer (`dslc_code`), leitura de `old-wordpress/db/meuimovelregular.sql` durante a restauração ou migração de credenciais/senhas de usuários reais do WordPress.

## 4. Estrutura proposta

```text
src/imports/snapshot/
  export.ts                    # leitura via Local API / dump controlado e empacotamento
  restore.ts                   # validação de integridade, upload de mídias e carga ordenada
  manifest.ts                  # geração e verificação de checksums SHA-256 e versão de schema
  run.ts                       # CLI unificada para export, verify e restore

.local/payload-snapshot/       # diretório padrão de saída/entrada portátil (gitignored ou artifact)
  snapshot-manifest.json       # inventário, hashes SHA-256, timestamp e compatibilidade de schema
  data/
    folders.json               # hierarquia de payload-folders
    media.json                 # metadados dos documentos de mídia
    globals.json               # estado serializado de header, footer e demais globals
    pages.json                 # páginas com árvore completa de blocks já traduzidos
  media/                       # cópia organizada dos arquivos físicos referenciados em media.json
```

O `package.json` passará a expor scripts dedicados (`snapshot:export`, `snapshot:verify`, `snapshot:restore`), independentes de `import:wordpress`.

## 5. Entrada e extração

- **Fonte da exportação (`export`)**: Instância Payload CMS previamente populada pelos importadores `MIR-001` a `MIR-012` (banco relacional com migrations aplicadas + storage local de mídia).
- **Fonte da restauração (`restore`)**: Pacote portátil `.local/payload-snapshot/` (ou arquivo compactado `.tar.gz` / `.zip` extraído no destino), contendo `snapshot-manifest.json`, `data/*.json` e `media/*`.
- **Pré-requisito estrutural**: O ambiente destino deve estar no mesmo commit de schema/migrations do Payload que gerou o snapshot (verificado via comparação de metadados no `snapshot-manifest.json`).

## 6. Contrato dos comandos

```bash
# 1. Na máquina origem (após concluir a migração do WordPress):
npm run snapshot:export -- --target-label mir-base-v1

# 2. Em qualquer máquina destino (sem precisar de old-wordpress/):
npx payload migrate
npm run snapshot:restore -- --dry-run
npm run snapshot:restore -- --apply --actor-id 1 --target-label mir-local
```

### Exportação (`snapshot:export`)
1. Consulta via Local API (`depth: 0`) todas as pastas (`payload-folders`), mídias (`media`), páginas (`pages`) e globals (`header`, `footer`).
2. Copia os binários de mídia do storage da instância para `.local/payload-snapshot/media/` calculando o hash SHA-256 de cada arquivo.
3. Gera `snapshot-manifest.json` com versão do schema, contagem de documentos por entidade e hashes de integridade de todos os JSONs e binários.

### Simulação de Restauração (`snapshot:restore --dry-run`)
Validação offline sem escrita no banco de dados. Verifica a presença e o hash SHA-256 de todos os arquivos listados em `snapshot-manifest.json`, valida referências cruzadas entre `pages -> media` e `globals -> media`, e confirma se todas as mídias físicas existem em `.local/payload-snapshot/media/`.

### Aplicação (`snapshot:restore --apply`)
1. Executa preflight de conexão com o banco, verifica se o schema está migrado e valida o `snapshot-manifest.json`.
2. Restaura primeiro `payload-folders` (respeitando a ordem pai -> filho) e mapeia `oldId -> newId`.
3. Faz upload/cadastro dos arquivos em `media` mantendo metadados editoriais (`alt`, `usage`, pasta) e registra o mapa `oldMediaId -> newMediaId`.
4. Remapeia referências de mídia dentro dos *blocks* das `pages` e dos `globals` (`header`, `footer`) utilizando o mapa de IDs resolvido.
5. Persiste `globals` e `pages` via Local API (`payload.updateGlobal`, `payload.create` / `payload.update`) e dispara os hooks de revalidação de cache.
6. Grava o estado restaurado no manifesto operacional local para evitar reprocessamento duplicado.

## 7. Mapeamento e resolução de dependências na restauração

| Ordem | Entidade Payload | Dependências | Estratégia de Resolução de IDs |
| --- | --- | --- | --- |
| 1 | `payload-folders` | Hierarquia interna (`parent`) | Ordenação topológica por profundidade; gera mapa `folderIdMap[origem] = destino`. |
| 2 | `media` | `folder` (`payload-folders`) | Upload via Local API anexando o binário de `snapshot/media/`; gera mapa `mediaIdMap[origem] = destino`. |
| 3 | `globals` (`header`, `footer`) | `media` (logos e ícones) | Substitui referências de ID de mídia pelo novo ID em `mediaIdMap` antes de `updateGlobal`. |
| 4 | `pages` (e `blocks`) | `media` e links internos (`pages`) | Passada 1: cria páginas remapeando IDs de mídia nos blocos e gera `pageIdMap`. Passada 2: resolve relacionamentos internos entre páginas, se houver. |

### Estratégia Alternativa para Bancos Idênticos (Snapshot SQL Direto)
Para ambientes que utilizam exatamente o mesmo SGBD (ex.: Postgres local -> Postgres homologação) sem necessidade de inspeção granular via JSON, admite-se o uso complementar de `pg_dump --data-only` + cópia do diretório de uploads, desde que acompanhado do mesmo `snapshot-manifest.json` para validação de versão de schema.

## 8. Mídias e pastas

- **Origem no pacote**: `.local/payload-snapshot/media/` preservando os caminhos relativos originais da collection `media`.
- **Destino no Payload**: Mesma estrutura lógica de pastas (`MIR/Compartilhado/Identidade`, `MIR/Paginas/...`) recriada na collection `payload-folders`.

| Artefato | Formato | Validação de Integridade | Papel |
| --- | --- | --- | --- |
| `snapshot-manifest.json` | JSON UTF-8 | Assinatura de hashes de todos os arquivos | Índice mestre e trava de compatibilidade de schema |
| `data/*.json` | JSON UTF-8 ordenado por `id` | SHA-256 registrado no manifesto | Carga editorial serializada |
| `media/*` | Binários originais (`png`, `jpg`, `pdf`, `svg`) | SHA-256 registrado no manifesto | Assets físicos reenviados via Payload Upload API |

## 9. Manifesto, identidade e conflitos

- O arquivo `snapshot-manifest.json` registra:
  - `schemaVersion` / identificador da última migration aplicada;
  - `sourceLabel` e data de geração;
  - `checksums`: mapa de caminho relativo -> SHA-256 para cada arquivo em `data/` e `media/`.
- **Proteção contra sobrescrita**:
  - Se o banco destino já contiver documentos nas collections alvo (`pages`, `media`) ou alterações manuais em `globals`, o comando `snapshot:restore --apply` aborta com erro de conflito, exigindo `--force` (ou banco recém-migrado vazio) para prosseguir.
  - Reexecuções sobre um ambiente já restaurado com o mesmo `manifestHash` são reconhecidas como idempotentes (no-op).

## 10. Escrita, falhas e auditoria

- Todas as escritas via Local API propagam o usuário executor (`context.user = actor`) e desabilitam notificações/efeitos externos desnecessários quando aplicável, mantendo hooks de revalidação do site (`revalidateSiteShellGlobal` e revalidação de páginas).
- Em caso de falha de integridade (hash divergente ou arquivo de mídia ausente no pacote), a execução é interrompida na fase de preflight antes de qualquer gravação no banco.
- Ao final da execução `--apply`, é emitido um relatório resumido (registros criados, mídias importadas, tempo total e status de validação).

## 11. Arquivos previstos e impacto persistido

| Arquivo / Coleção / Global | Impacto | Migração de schema necessária? |
| --- | --- | --- |
| `src/imports/snapshot/export.ts` | Exportação do estado editorial traduzido para JSON + mídias | Não |
| `src/imports/snapshot/restore.ts` | Restauração ordenada e remapeamento de IDs via Local API | Não |
| `src/imports/snapshot/manifest.ts` | Geração e verificação de integridade SHA-256 | Não |
| `src/imports/snapshot/run.ts` | CLI para `export`, `verify` e `restore` | Não |
| `package.json` | Adição dos scripts `snapshot:export`, `snapshot:verify` e `snapshot:restore` | Não |
| `.gitignore` | Inclusão de `.local/payload-snapshot/` (caso distribuído como release/artifact externo) | Não |

## 12. Validação e critérios de aceite

- [ ] `npm run snapshot:export` gera `.local/payload-snapshot/` completo a partir de uma instância populada, incluindo `snapshot-manifest.json`, `data/*.json` e `media/*`.
- [ ] `npm run snapshot:restore -- --dry-run` valida todos os hashes SHA-256 e referências de mídia sem conexão com o banco de dados.
- [ ] Em uma máquina limpa (sem a pasta `old-wordpress/`), executar `npx payload migrate` seguido de `npm run snapshot:restore -- --apply` remonta todas as páginas, blocos, globals (`header`, `footer`), pastas e mídias com fidelidade visual idêntica à origem.
- [ ] Tentativa de restaurar sobre um banco já populado sem `--force` é bloqueada com mensagem clara de conflito.
- [ ] Reexecução com o mesmo snapshot já aplicado é detectada como idempotente e não duplica mídias nem páginas.

## 13. Registro desta especificação

- Decisões: desacoplar completamente a extração do WordPress (`import:wordpress`) da reprodução de ambientes (`snapshot:restore`); utilizar exportação estruturada via Local API com remapeamento topológico de IDs (`folders -> media -> globals -> pages`) para garantir portabilidade entre bancos SQLite e Postgres; exigir verificação de SHA-256 antes de qualquer escrita.