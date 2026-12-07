# Rotina de lote: 5 artigos por rodada

Roteiro completo da publicação diária do Review Produtos. É executado por uma **Routine do Claude Code** (assinatura do Claude, sem chave de API paga) 5 vezes por dia, às 08:52, 11:52, 14:52, 17:52 e 20:52 de Brasília. Cada rodada publica **1 artigo**, diluído ao longo do dia: **3 comparativos (2 ou 3 produtos) e 2 reviews de produto único por dia** (08:52, 14:52 e 20:52 = comparativo; 11:52 e 17:52 = review). A Amazon faz 5 por dia; com a Shopee são 10 por dia. **Onde este roteiro fala em 5 artigos/5 redatores por rodada, leia 1 artigo/1 redator**, e a etapa 3b atualiza o preço de 1 artigo antigo por rodada. Limite diário: se já houver 5 temas com `published_at` igual a hoje (UTC) na fila, a rodada encerra sem publicar. Listas "os N melhores" não entram mais na rotina diária (as já publicadas seguem no ar).

Ele substitui o antigo agendamento do GitHub Actions (`.github/workflows/publicar-artigos.yml`), que segue disponível só para disparo manual com `ANTHROPIC_API_KEY`. O padrão editorial, a fila, o schema e o validador são os mesmos; nada muda na qualidade.

Trabalhe sozinho até o fim, sem perguntar nada ao usuário.

## 1. Preparar um clone isolado

```bash
rm -rf /tmp/rp-lote-*                                   # clones órfãos de rodadas anteriores
DIR=/tmp/rp-lote-$(date +%s)
git clone -q https://github.com/vocacaodepai/reviewprodutos "$DIR" && cd "$DIR"
git checkout -q -B claude/lote-$(TZ=America/Sao_Paulo date +%Y%m%d-%H%M) origin/main
npm ci --silent
```

Todo o trabalho (artigos, validação, commit, push) acontece nesse clone. Nunca trabalhe em `/home/user/reviewprodutos`, que é usado em conversas com o usuário. No fim, sempre `rm -rf "$DIR"`, publicando ou não.

Leia, no clone, inteiros: `CLAUDE.md`, `docs/PADRAO-EDITORIAL.md`, `src/content.config.ts` e este arquivo.

## 2. Escolher 5 temas da fila

Fila: `content/queue/topics.json` (`temas[]`, com `status` pending | in_progress | published | skipped).

1. Considere só `status: "pending"`, menor `prioridade` primeiro, na ordem do arquivo.
2. Só `tipo: review` ou `tipo: comparativo` (ignore `lista`). Os 5 temas devem ser de **5 categorias diferentes**. O formato do artigo da rodada segue o horário (comparativo ou review, ver acima). Se faltar tema de um formato, complete com o outro e avise no informe.
3. Antes de aceitar um tema, confira se o site já não cobre o mesmo produto principal com a mesma intenção (`ls src/content/artigos/*/` e `grep -rl "<modelo>" src/content/artigos`). Review de um produto que já aparece numa lista é permitido (intenções diferentes); dois reviews do mesmo produto não. Se duplicar, marque `skipped` com o motivo e pegue o próximo.
4. Confira se não há PR aberto de lote anterior ainda não mesclado (`mcp__github__list_pull_requests`, state open, head `claude/lote-*`). Se houver, não repita os temas dele.

## 3. Escrever os 5 artigos em paralelo

Lance **5 subagentes em paralelo** (ferramenta Agent, um por tema, todos na mesma mensagem), cada um com o prompt abaixo preenchido com o `id` do tema e o caminho do clone. Escrever em paralelo mantém a qualidade de cada artigo (contexto limpo por tema) e cabe na janela da rodada.

```text
Você é redator do site reviewprodutos.com.br (repositório em <DIR>). Escreva UM artigo novo, completo e publicável, no estilo direto de comparativo/review (resumo em 3 pontos no veredito, uma seção curta por produto com botão de compra logo depois, "Qual comprar" por perfil, FAQ; 1.000 a 1.600 palavras; comparativo com 2 ou 3 produtos de faixas diferentes da mesma categoria), para o tema da fila editorial com id `<ID>` (veja o objeto em content/queue/topics.json: tipo, categoria, subcategoria, funil, titulo_sugerido, problema, palavras_chave, produtos_candidatos).

1. Leia por inteiro docs/PADRAO-EDITORIAL.md (padrão obrigatório, inclusive regras YMYL de saúde e bebês), src/content.config.ts (schema) e CLAUDE.md. Use como modelo de formato um artigo publicado do mesmo tipo em src/content/artigos/ (review: cozinha/liquidificador-philips-walita-daily-e-bom.md; comparativo: cozinha/dolce-gusto-ou-nespresso-cafeteira-de-capsula.md). Veja src/data/categorias.json para subcategorias válidas.
2. Pesquise na web (WebSearch/WebFetch) produtos REAIS vendidos na Amazon.com.br: ASIN correto (URL /dp/ASIN), especificações oficiais, garantia, assistência, voltagem, relatos de consumidores FORA da Amazon (Reclame Aqui, fóruns, YouTube, veículos especializados). Nunca invente ASIN (ASIN só de URL real amazon.com.br/dp/ASIN, ver "ASIN não verificado" abaixo), nunca cite preço exato, nunca use estrelas/nº de avaliações da Amazon nem parafraseie avaliações da Amazon. Se um candidato não existir mais, escolha o modelo atual equivalente.
3. Para cada produto, preencha `precoMercado` (estimativa de preço de MERCADO, nunca o preço da Amazon): faixa típica atual nas principais lojas (`min`, `max` em reais, `referencia` AAAA-MM), `historico` dos últimos 6 a 12 meses só com pontos que você viu em comparadores (Buscapé, Zoom, Google Shopping, JáCotei, ofertas datadas), `tendencia` se o histórico sustentar, `observacao` opcional e `fontes` (comparadores/outras lojas, não a Amazon). Arredonde (abaixo de R$ 100 inteiro; até R$ 1.000 múltiplos de 10; acima, de 50). Sem dado confiável, deixe sem `precoMercado`. Nunca escreva R$ no corpo do texto.
4. Rode `node scripts/find-image.mjs ASIN1 ASIN2 ...` e use o resultado em imagem.src (fonte: amazon). O campo title deve confirmar que o ASIN é o produto certo. Se a Amazon não devolver imagem, busque a foto do MESMO produto exato na Shopee (`node scripts/shopee.mjs buscar "<modelo>" 8 1`, varie a busca se der System Error) e use-a com `fonte: shopee`. Nunca publique capa ou produto sem foto real (seção 3c).
5. Grave em src/content/artigos/<categoria>/<slug>.md (slug curto, sem acentos, sem ano). autor: bruno-danello. pubDate e updatedDate: data de hoje em Brasília. Sem rascunho. testadoFisicamente: false e nunca "testamos". Sem seção de fontes, sem parágrafo do tipo "As fontes foram..." (nem em "Como escolhemos") e sem "Como este conteúdo foi produzido" no corpo; fontes só no frontmatter. Sem links no corpo. Use a palavra "artigo", nunca "guia" ("neste artigo", "para quem é este artigo"). Nunca mencione que o texto foi feito com IA (IA só pode aparecer como característica de um produto). Preencha `relacionados` com slugs existentes.
6. Valide: `node scripts/validate-content.mjs --images` deve passar para o seu arquivo; corrija até passar. NÃO rode npm run build, NÃO faça commit, NÃO altere código do site nem outros artigos.
7. Ao final: `node scripts/update-queue.mjs <ID> published <slug>`. Se for impossível: `node scripts/update-queue.mjs <ID> skipped --erro "motivo"`.

Responda só com: caminho do arquivo, ASIN(s), nº de palavras do corpo e resultado da validação.
```

Se um subagente falhar ou o tema for pulado, a rodada segue com os artigos que ficaram prontos (não substitua por outro tema na mesma rodada; ele entra na próxima).

## 3c. Foto sempre real e substituição pela Shopee (regra do dono)

Nenhum artigo pode ter capa ou produto sem foto; a imagem neutra é proibida (o validador rejeita). Ordem de busca da foto de cada produto:

1. `find-image.mjs` (Amazon, `fonte: amazon`).
2. Foto do mesmo produto exato na Shopee, por `node scripts/shopee.mjs buscar` (campo `imagem`, `fonte: shopee`). Serve também em artigo da Amazon; confira o modelo, a cor e a marca olhando a imagem.
3. Foto de loja ou do fabricante (`fonte: fabricante`) só se o arquivo for de domínio público do fabricante.

ASIN ainda não confirmado ao vivo só entra com `asinVerificado: false` se TODAS valerem: ASIN de URL real `amazon.com.br/dp/ASIN` com título do modelo exato; foto real do mesmo produto (itens acima); produto de baixo risco (sem voltagem/variantes, sem saúde, bebês ou segurança). O `verify-asins.mjs --apply` confirma depois.

**Substituição:** se algum produto do tema da Amazon ficar sem foto real, ou o artigo da Amazon não puder ser produzido por qualquer motivo (bloqueio, ASIN, tema pulado), NÃO fique sem artigo: publique no lugar um artigo da Shopee do mesmo formato (comparativo ou review) seguindo `docs/rotinas/lote-shopee.md`, para manter a quantidade e a qualidade completa do dia. No informe, diga qual tema da Amazon foi substituído e por quê. Esse artigo conta no dia como Shopee, e o tema da Amazon volta à fila (`pending`) para outra rodada, e o limite diário da Amazon não é consumido.

Em toda rodada (seção 5), rode `node scripts/verify-asins.mjs --apply`; confirmados entram no PR da rodada e DIVERGENTE vira correção imediata. Cite no informe quantos ASINs seguem pendentes.

## 3b. Atualizar preços de mercado (toda rodada)

Os comparadores só mostram cerca de 40 dias de histórico, então o site monta o próprio histórico mês a mês. Em toda rodada, escolha até **5 artigos já publicados** cujo `precoMercado.referencia` seja de um mês anterior ao atual (os mais antigos primeiro) e, para cada produto deles:

1. Pesquise a faixa típica atual do modelo exato em comparadores e lojas (nunca a Amazon), com as mesmas regras de arredondamento.
2. Mova a faixa antiga para `historico` (`{ periodo: <referencia antiga>, min, max }`), mantendo no máximo 12 pontos.
3. Grave a nova faixa em `min`/`max`, `referencia` = mês atual, e ajuste `tendencia` (caindo, estavel ou subindo, comparando com os pontos anteriores) e `fontes`.
4. Produto que ainda não tem `precoMercado`: tente de novo; se achar dado confiável, crie o campo.

Pode ser feito por um 6º subagente em paralelo aos redatores. Só muda o frontmatter `precoMercado`; nada no corpo.

## 4. Revisar e validar o lote

1. Leia cada artigo novo inteiro e confira o checklist da seção 10 do padrão editorial: veredito no topo, duplo funil, contras reais, contexto brasileiro (voltagem, garantia, assistência), nenhum preço no corpo e nenhum preço da Amazon (só a estimativa `precoMercado`), nenhuma estrela da Amazon, nenhum "testamos", nenhuma fonte no corpo.
2. Rode, no clone, e corrija até tudo passar:

```bash
npx astro check                              # 0 erros
node scripts/validate-content.mjs --images   # todos válidos
npm run build                                # build + índice de busca
```

3. `git status --short` só pode mostrar arquivos em `src/content/artigos/` (novos, preços atualizados no passo 3b ou correções vindas do passo 5) e a fila `content/queue/topics.json`. Nada de código, docs ou configuração no PR do lote. Nenhum segredo no diff.

## 5. Revisão de erros e segurança do site (toda rodada)

Depois do build do passo 4, ainda no clone:

```bash
node scripts/site-health.mjs --live
```

Rode também `node scripts/verify-asins.mjs --apply` (seção 3c). `PENDENTE` não bloqueia; `DIVERGENTE` bloqueia o artigo até corrigir.

O script confere: `relacionados` que apontam para artigos inexistentes, links e recursos internos quebrados no site gerado, links da Amazon sem a tag `reviewprodutos-20` ou sem `rel="sponsored"`, textos proibidos (fontes, menção a IA), arquivos essenciais (sitemap, robots, RSS, busca), segredos versionados no repositório, vulnerabilidades altas ou críticas nas dependências de produção (`npm audit`) e o site no ar (status das páginas principais, cabeçalhos de segurança, redirecionamentos http → https e www → domínio sem www).

Além do script, faça uma revisão rápida de segurança do que mudou na `main` desde a rodada anterior (`git log --since="8 hours ago" -p origin/main -- . ':!src/content' ':!content/queue'`): scripts ou HTML injetado, links externos sem `rel`, segredos, dependências novas, mudanças em `vercel.json`, nos workflows ou nos scripts de layout (AdSense, Analytics, consentimento de cookies).

Como tratar o que aparecer:

- **Erro em artigo** (relacionado inexistente, link interno quebrado, texto proibido, link sem tag): corrija no próprio lote. Esses ajustes podem tocar artigos já publicados e entram no mesmo PR, citados no corpo do PR.
- **Erro em código, configuração ou dependência**: não misture com o lote. Abra um PR separado (`claude/manutencao-AAAAMMDD-HHMM`) com a correção mínima, rode `npx astro check`, `node scripts/validate-content.mjs --images`, `npm run build` e `node scripts/site-health.mjs` (zero erro) e mescle com merge commit quando o CI ficar verde.
- **Algo que exige decisão do dono, ou correção grande ou arriscada** (troca de domínio na Vercel, atualização com quebra de compatibilidade, falha de segurança séria): não altere. Descreva no informe final, com o que precisa ser feito.
- **AVISO** do script não bloqueia a publicação; só entra no informe quando for novo ou exigir ação do dono.

## 6. Publicar

1. Commit em português, sem citar modelo: `conteúdo: publica N artigos, lote DD/MM HH:MM BRT`, com a lista de títulos no corpo.
2. `git push -u origin <branch>` e abra o PR para `main` (`mcp__github__create_pull_request`, pronto para revisão) com a lista dos artigos e o resultado das validações.
3. Aguarde o CI (`build`) e a pré-visualização da Vercel ficarem verdes (`mcp__github__pull_request_read` com `get_check_runs`, com pausas entre as consultas). Se algo falhar, corrija no mesmo branch e empurre de novo.
4. Mescle com **merge commit** (`mcp__github__merge_pull_request`, `merge_method: "merge"`, `expectedHeadSha` do head), autorizado no `CLAUDE.md`. Não termine antes de `merged: true`, salvo erro real que você não conseguiu resolver.
5. `rm -rf "$DIR"`.

## 7. Informe final

Poucas frases em português, sem travessão: quantos artigos entraram e quais (títulos curtos), temas pulados e por quê, uma linha da revisão de erros e segurança ("nenhum problema" ou o que foi encontrado e corrigido, e o que depende do dono) e o link https://reviewprodutos.com.br. Se nada foi publicado, diga o motivo em uma frase.

Termine sempre com **Pendências do dono**: a lista de `docs/PENDENCIAS-DONO.md`, um item por linha com o link de onde fazer. Se o `site-health --live` mostrar que um item foi resolvido (por exemplo, o aviso do www sumiu), diga que foi resolvido e remova o item do arquivo num PR de manutenção.

## Manutenção da fila

Quando restarem menos de 40 temas `pending` de review ou comparativo, gere mais 100 (metade `review`, metade `comparativo` de 2 ou 3 produtos, sem `lista`) seguindo o formato do arquivo e a taxonomia de `src/data/categorias.json` (mistura de reviews, comparativos e listas; metade fundo de funil, metade topo/meio com `problema` preenchido) e inclua no PR da rodada.


## Fotos e comissão (decisões do dono, 05/12/2026)

- **Fotos dos produtos vêm da API:** na Amazon, a imagem oficial do ASIN; na Shopee, o `imageUrl` da API de Afiliados. Se a API não trouxer foto, seguir como antes (foto real do mesmo produto exato; sem foto real, o produto não entra). No site, o `/amz/preco.js` atualiza a foto pela API quando confirma que é o mesmo produto.
- **Shopee, comissão:** entre produtos igualmente bons para o leitor, dar destaque aos de comissão 8% ou mais (`commissionRate` da API), principalmente entre R$ 100 e R$ 500. Nunca recomendar produto pior só pela comissão.
- **Links novos da Shopee** com `subIds ["reviewprodutos","site"]` no `generateShortLink`, para saber de onde veio a venda.

## APIs de produto: usar o máximo (decisão do dono, 06/12/2026; vale aqui desde 07/12)

Regra completa em `/root/agencia-lirio-blogs/apis-de-produto.md` (KVM 8) e `/root/fábricadeblogs/apis-de-produto.md` (KVM 4). Resumo para esta rotina:
- A API é a primeira fonte de cada produto; raspar página só para o que ela não entregar. Chaves só por ambiente (`/root/.config/apis/apis.env`), nunca em arquivo, log ou PR.
- Shopee: ao achar um produto, guarde no JSON/artigo tudo o que o `productOfferV2` entrega (`price`, `priceMin/Max`, `priceDiscountRate`, `sales`, `ratingStar`, `shopName`, `shopType`, `commissionRate`, `imageUrl`) com a data da consulta. Use `sales` e `ratingStar` do anúncio no texto, dizendo que são do anúncio e podem somar versões.
- Amazon: ficha técnica, marca, EAN, variações/voltagens, vendedor e disponibilidade vêm do `getItems`/`getVariations`. Nota e avaliações não vêm: não prometer nem inventar. Link só com a tag `reviewprodutos-20`.
- Pautas: priorize pelo que vende. O relatório de vendas da Shopee (`/root/agencia-lirio-blogs/metricas/shopee/vendas-AAAAMMDD.md`, gerado por `/opt/amazon/vendas_shopee.py`) e `sales` da API alimentam a fila.
- Casar o mesmo produto nas duas lojas por EAN, marca e modelo; botão nas duas só quando confirmado.
- Preço sempre em faixa e com data; foto nunca gerada por IA.


Shopee, sub_id (decisão do dono, 07/12/2026): todo link novo da Shopee sai de `generateShortLink` com `subIds` = [domínio do site sem ponto e sem hífen, "site"] (ex.: ["reviewcasaecozinha","site"]), só letras e números. O offerLink da busca não leva sub_id: passe o productLink pela mutation. Os links já publicados ganham o sub_id sozinhos no toque (/amz/preco.js, dados em /opt/amazon/dados/subid.json).
