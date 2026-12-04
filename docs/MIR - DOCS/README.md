# Documentação do Meu Imóvel Regular

Documentos específicos do portal e da migração do legado WordPress para a base Next.js e Payload CMS.

- [Planejamento da migração](./plano-migracao-wordpress.md): evidências, decisões pendentes, etapas, mapeamento preliminar e critérios de validação. Status: proposta, sem implementação.
- [Levantamento de old-wordpress](./analise-old-wordpress.md): inspeção estática do código, dump e mídias recebidos, com páginas encontradas, estrutura Live Composer e limites da cópia.
- [Mapa de composição da Home](./mapas/mapa-composicao-home.md): ordem real das seções, fontes por registro/caminho JSON, imagens, documentos e blocos Payload candidatos.
- [Schema do banco legado](./banco-legado-schema.md): contexto e DDL do dump; não representa os dados atuais do MySQL nem o schema do Payload.
- [MIR-001 — Importador da Home](./specs/mir-001-importador-home.md): contrato de scripts por página, simulação, pastas de mídia, rascunho e reexecução segura. Código implementado; aplicação na instância e validação manual pendentes.
- [MIR-002 — Importador de Entenda a Lei](./specs/mir-002-importador-entenda.md): tradução da página Entenda a Lei, incorporação de vídeo do YouTube via `videoBlock`, blocos de modalidades e saneamento de links.
- [MIR-003 — Importador de Benefícios](./specs/mir-003-importador-beneficios.md) e [guia operacional](./relatorio-specs/importador-beneficios.md): seis blocos, listas por público-alvo e reuso de mídias. Código implementado; revisão no Admin pendente.
- [MIR-004 — Importador de Situação do Imóvel](./specs/mir-004-importador-situacao.md) e [guia operacional](./relatorio-specs/importador-situacao.md): cinco blocos, orientações de consulta ao CEDI (SQL), mockup ilustrativo e CTA externo. Código implementado; revisão no Admin pendente.
- [MIR-005 — Importador de Dúvidas Frequentes (FAQ)](./specs/mir-005-importador-faq.md) e [guia operacional](./relatorio-specs/importador-faq.md): 29 perguntas em dois acordeões, seis imagens e quatro canais de atendimento. Código implementado; revisão no Admin pendente.
- [MIR-006 — Importador da Cartilha](./specs/mir-006-importador-cartilha.md) e [guia operacional](./relatorio-specs/importador-cartilha.md): três blocos, capa e CTA com relação ao PDF na biblioteca de mídia. Código implementado; revisão no Admin pendente.
- [MIR-007 — Importador de Regularização Automática](./specs/mir-007-importador-regularizacao-automatica.md) e [guia operacional](./relatorio-specs/importador-regularizacao-automatica.md): nove blocos, cinco imagens, quatro manuais reutilizados e alerta institucional. Código implementado; revisão no Admin pendente.
- [MIR-008 — Importador de Regularização Declaratória Simplificada](./specs/mir-008-importador-regularizacao-declaratoria-simplificada.md) e [guia operacional](./relatorio-specs/importador-regularizacao-declaratoria-simplificada.md): nove blocos, quatro imagens exclusivas, reuso de cinco assets e alerta crítico de ausência de comunicado. Código implementado; revisão no Admin pendente.
- [MIR-009 — Importador de Regularização Declaratória](./specs/mir-009-importador-regularizacao-declaratoria.md) e [guia operacional](./relatorio-specs/importadores-declaratoria-comum.md): 12 blocos, Outorga/Anuências e comunicado único. Implementado; revisão institucional pendente.
- [MIR-010 — Importador de Regularização Comum](./specs/mir-010-importador-regularizacao-comum.md) e [guia operacional](./relatorio-specs/importadores-declaratoria-comum.md): 12 blocos, correção de legislação e reuso das mídias de Outorga. Implementado; revisão institucional pendente.
- [MIR-011 — Importador do Cabeçalho](./specs/mir-011-importador-header.md) e [guia operacional](./relatorio-specs/importador-header.md): template de cabeçalho, dois logos, menu principal com cinco links ordenados e pasta compartilhada de identidade. Código implementado; aplicação e revisão no Admin pendentes.
- [MIR-012 — Importador do Rodapé](./specs/mir-012-importador-footer.md) e [guia operacional](./relatorio-specs/importador-footer.md): template de rodapé, logo PMSP, contatos, endereço, redes sociais e links institucionais. Código implementado; aplicação e revisão no Admin pendentes.
- [MIR-013 — Snapshot e restauração editorial](./specs/mir_013_snapshot_e_restaura_o_de_conte_do_traduzido_portabilidade.md) e [guia de uso](../../src/imports/snapshot/README.md): pacote versionável com páginas, globals, pastas, temas e mídias; verificação offline e restauração com checkpoint em PostgreSQL vazio. Implementado; teste em outra máquina e comparação visual ainda pendentes.
- [Operação do importador da Home](./relatorio-specs/importador-home.md): comandos, ambiente, checkpoints, conflitos e resultados dos testes.
- [MIR-002 — Importador de Entenda a Lei](./specs/mir-002-importador-entenda.md) e [guia operacional](./relatorio-specs/importador-entenda.md): oito blocos, cinco imagens, reuso de mídias e vídeo nativo. Código implementado; aplicação na instância e revisão manual pendentes.
- [Contexto da base CMS](../CMS%20-%20DOCS/README.MD) e [specs da base](../CMS%20-%20DOCS/specs/README.md).

Para preparar uma instância nova com o conteúdo editorial já convertido, use o pacote MIR-013 e siga o guia de restauração acima. Os importadores WordPress continuam documentados para a construção ou atualização do conteúdo na origem.

Os mapas de composição ficam em `mapas/`, com um documento por página.

- [Importação completa das dez páginas](./relatorio-specs/importacao-completa.md): comando único, relatório e atualização de links locais.
- [Auditoria dos links do domínio legado](./mapas/auditoria-links-internos.md): rotas correspondentes e tratamento de documentos.
