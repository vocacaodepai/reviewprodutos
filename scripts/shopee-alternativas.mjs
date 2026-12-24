#!/usr/bin/env node
/**
 * Acha, na API de Afiliados da Shopee, o MESMO produto de cada item da Amazon e grava `shopeeAlt` no frontmatter
 * (botão "Comprar agora na Shopee" ao lado do da Amazon). Credenciais só por variáveis de ambiente.
 *
 * Uso:
 *   node scripts/shopee-alternativas.mjs buscar [--limite N]   # consulta a API e grava o cache (retoma de onde parou)
 *   node scripts/shopee-alternativas.mjs similares             # onde não há o mesmo produto, busca uma opção similar (botão 'Ver opção similar')
 *   node scripts/shopee-alternativas.mjs aplicar               # escreve `shopeeAlt` nos artigos, só onde a correspondência é segura
 *   node scripts/shopee-alternativas.mjs relatorio             # resumo do cache
 * Cache: SHOPEE_ALT_CACHE (padrão /tmp/shopee-alt-cache.json), uma entrada por ASIN.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import matter from 'gray-matter';

const ROOT = new URL('../src/content/artigos/', import.meta.url).pathname;
const CACHE = process.env.SHOPEE_ALT_CACHE || '/tmp/shopee-alt-cache.json';
const ENDPOINT = 'https://open-api.affiliate.shopee.com.br/graphql';
const FIELDS = 'itemId shopId productName shopName shopType ratingStar sales offerLink';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const compact = (s) => norm(s).replace(/[^a-z0-9]/g, '');
const palavras = (s) => norm(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
const ACESSORIO = ['capa', 'refil', 'refis', 'peca', 'pecas', 'compativel', 'substituto', 'adaptador', 'suporte', 'protetor', 'kit de', 'filtro para', 'reposicao', 'defletor', 'grelha', 'tampa', 'resistencia', 'manual', 'adesivo', 'case', 'pelicula', 'cabo para', 'carregador para', 'controle', 'remoto', 'adorno', 'carga', 'cargas', 'lamina', 'laminas', 'cartucho', 'sache', 'pack', 'amostra', 'miniatura', 'brinquedo', 'baby', 'infantil', 'usado', 'seminovo', 'vitrine', 'lateral', 'bateria para', 'tela para', 'fonte para', 'gaveta', 'engrenagem', 'motor para', 'borracha', 'vedacao', 'mangueira para', 'tela', 'display', 'interruptor', 'induzido', 'viseira', 'carcaca', 'capinha', 'helice', 'pa do', 'rolamento', 'escova de carvao', 'filtro de reposicao', 'completo para', 'original para', 'compativel', 'estojo', 'pulseira', 'pinca', 'bolsa para', 'cinto', 'case para'];

function listar(dir = ROOT, acc = []) {
  for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? listar(p, acc) : p.endsWith('.md') && acc.push(p); }
  return acc;
}

function produtosAmazon() {
  const porAsin = new Map();
  for (const arq of listar()) {
    const { data } = matter(readFileSync(arq, 'utf8'));
    for (const p of data.produtos ?? []) {
      if ((p.loja ?? 'amazon') !== 'amazon' || !p.asin || porAsin.has(p.asin)) continue;
      porAsin.set(p.asin, { asin: p.asin, nome: p.nome, marca: p.marca ?? '', modelo: p.modelo ?? '' });
    }
  }
  return [...porAsin.values()];
}

async function gql(query) {
  const { SHOPEE_APP_ID: APP_ID, SHOPEE_SECRET: SECRET } = process.env;
  if (!APP_ID || !SECRET) { console.error('Defina SHOPEE_APP_ID e SHOPEE_SECRET no ambiente.'); process.exit(2); }
  for (let t = 0; t < 4; t++) {
    const payload = JSON.stringify({ query });
    const ts = Math.floor(Date.now() / 1000);
    const signature = createHash('sha256').update(`${APP_ID}${ts}${payload}${SECRET}`).digest('hex');
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `SHA256 Credential=${APP_ID}, Timestamp=${ts}, Signature=${signature}` }, body: payload });
      const json = await res.json();
      if (!json.errors?.length) return json.data;
      if (/rate limit/i.test(JSON.stringify(json.errors))) { console.error('limite de requisições; aguardando 90 s'); await new Promise((r) => setTimeout(r, 90000)); t--; continue; }
    } catch {}
    await new Promise((r) => setTimeout(r, 1500 * (t + 1)));
  }
  return null;
}

/** Termos de identificação do produto: marca + parte do modelo/nome. */
function consulta(p) {
  const base = p.modelo && !norm(p.nome).startsWith(norm(p.modelo)) ? `${p.marca} ${p.modelo}` : p.nome;
  return palavras(base).slice(0, 8).join(' ');
}

const GEN = [['masculin', 'masculino'], ['feminin', 'feminino']];
const generoOk = (a, b) => { const x = norm(a); const y = norm(b); return GEN.every(([k]) => !(y.includes(k) && !x.includes(k)) || !(/(masculin|feminin)/.test(x))) && !(x.includes('masculin') && y.includes('feminin')) && !(x.includes('feminin') && y.includes('masculin')); };

/** Pontua o anúncio: null = não é o mesmo produto. */
function avaliar(p, n) {
  const nome = norm(n.productName); const c = compact(n.productName);
  const marca = compact(p.marca);
  if (marca && !c.includes(marca)) return null;
  if (!generoOk(p.nome, n.productName)) return null;
  // acessório/peça: só aceita se o produto da Amazon também for dessa categoria
  if (ACESSORIO.some((a) => nome.includes(a) && !norm(p.nome).includes(a))) return null;
  const modeloToks = palavras(p.modelo).filter((w) => !(marca && w === marca));
  const comDigito = modeloToks.filter((w) => /\d/.test(w));
  // "palavra número" do nome da Amazon (ex.: "pad 7") precisa aparecer igual no anúncio, senão é outro modelo
  const UN = new Set(['unidades', 'unidade', 'un', 'pecas', 'peca', 'litros', 'l', 'kg', 'g', 'ml', 'w', 'v', 'polegadas', 'pol', 'gb', 'tb', 'x', 'cm', 'mm', 'm', 'anos', 'meses', 'pessoas', 'lugares', 'velocidades']);
  const pn = palavras(p.nome); const pt = ` ${palavras(n.productName).join(' ')} `;
  for (let i = 0; i < pn.length - 1; i++) {
    if (/^[a-z]{2,}$/.test(pn[i]) && /^\d{1,3}$/.test(pn[i + 1]) && !UN.has(pn[i + 2] ?? '') && !UN.has(pn[i]) && !pt.includes(` ${pn[i]} ${pn[i + 1]} `)) return null;
  }
  const palTitulo = new Set(palavras(n.productName));
  if (comDigito.length) { if (!comDigito.every((w) => (/^\d+$/.test(w) ? palTitulo.has(w) : c.includes(w)))) return null; }
  else {
    const STOP = new Set(['de', 'da', 'do', 'para', 'com', 'e', 'em', 'a', 'o', 'por', 'kit', 'cor']);
    const pal = [...new Set([...modeloToks, ...palavras(p.nome).filter((w) => !STOP.has(w) && w !== marca).slice(0, 5)])];
    const ok = pal.filter((w) => nome.includes(w)).length;
    if (ok / pal.length < 0.85) return null;
  }
  // números do nome (capacidade, litros, quantidade) não podem divergir
  const nums = (s) => new Set((norm(s).match(/\d+(?:[.,]\d+)?\s?(?:l|litros?|ml|kg|g|w|v|volts?|un|unidades?|pcs|pecas|polegadas|pol|gb|tb|m|cm|mm)\b/g) ?? []).map((x) => x.replace(/\s|s$/g, '').replace(/litros?/, 'l').replace(/volts?/, 'v').replace(/unidades?/, 'un')));
  const a = nums(p.nome); const b = nums(n.productName);
  for (const x of a) { const unit = x.replace(/[\d.,]/g, ''); const mesmoUnit = [...b].filter((y) => y.replace(/[\d.,]/g, '') === unit); if (mesmoUnit.length && !mesmoUnit.includes(x)) return null; }
  if (!(n.shopType ?? []).length && Number(n.sales) < 10) return null;
  const mall = (n.shopType ?? []).includes(1); const star = (n.shopType ?? []).some((t) => t === 2 || t === 4);
  return (mall ? 1000 : star ? 500 : 0) + Math.min(Number(n.sales) || 0, 400) + (Number(n.ratingStar) >= 4.5 ? 100 : Number(n.ratingStar) >= 4 ? 50 : 0);
}

/** Opção similar (mesmo tipo de produto, outra marca/modelo): aceita só anúncio bem avaliado e vendido. */
function avaliarSimilar(p, n) {
  const nome = norm(n.productName);
  if (ACESSORIO.some((a) => nome.includes(a) && !norm(p.nome).includes(a))) return null;
  const marca = compact(p.marca);
  const STOP = new Set(['de', 'da', 'do', 'para', 'com', 'e', 'em', 'a', 'o', 'por', 'kit', 'cor']);
  const tipo = palavras(p.nome).filter((w) => !STOP.has(w) && w !== marca && !/\d/.test(w)).slice(0, 3);
  if (tipo.length < 2 || tipo.filter((w) => nome.includes(w)).length < tipo.length) return null;
  if (!generoOk(p.nome, n.productName)) return null;
  const mall = (n.shopType ?? []).includes(1); const star = (n.shopType ?? []).some((t) => t === 2 || t === 4);
  if (!(Number(n.ratingStar) >= 4.3) || !(Number(n.sales) >= 30 || mall)) return null;
  return (mall ? 1000 : star ? 500 : 0) + Math.min(Number(n.sales) || 0, 400) + Number(n.ratingStar) * 10;
}

const lerCache = () => (existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {});
const [cmd, ...resto] = process.argv.slice(2);

if (cmd === 'buscar') {
  const lim = resto.includes('--limite') ? Number(resto[resto.indexOf('--limite') + 1]) : Infinity;
  const cache = lerCache(); let feitos = 0;
  for (const p of produtosAmazon()) {
    if (cache[p.asin] || feitos >= lim) continue;
    const q = consulta(p);
    const d = await gql(`{ productOfferV2(keyword: ${JSON.stringify(q)}, limit: 20, sortType: 2) { nodes { ${FIELDS} } } }`);
    if (!d) { console.error(`falha na API: ${p.asin}`); continue; }
    const cand = d.productOfferV2.nodes.map((n) => ({ n, s: avaliar(p, n) })).filter((x) => x.s !== null).sort((x, y) => y.s - x.s);
    const best = cand[0]?.n;
    cache[p.asin] = { nome: p.nome, consulta: q, achou: best ? { itemId: best.itemId, shopId: best.shopId, link: best.offerLink, loja: best.shopName, titulo: best.productName, mall: (best.shopType ?? []).includes(1), nota: best.ratingStar, vendas: best.sales } : null, candidatos: cand.length };
    feitos++;
    if (feitos % 25 === 0) writeFileSync(CACHE, JSON.stringify(cache, null, 1));
    await new Promise((r) => setTimeout(r, 3000));
  }
  writeFileSync(CACHE, JSON.stringify(cache, null, 1));
  console.log(`consultados agora: ${feitos}; no cache: ${Object.keys(cache).length}`);
} else if (cmd === 'similares') {
  const cache = lerCache(); let feitos = 0;
  for (const p of produtosAmazon()) {
    const e = cache[p.asin]; if (!e || e.achou || e.similar !== undefined) continue;
    const q = palavras(p.nome).filter((w) => w !== compact(p.marca)).slice(0, 5).join(' ');
    const d = await gql(`{ productOfferV2(keyword: ${JSON.stringify(q)}, limit: 20, sortType: 2) { nodes { ${FIELDS} } } }`);
    if (!d) continue;
    const cand = d.productOfferV2.nodes.map((n) => ({ n, s: avaliarSimilar(p, n) })).filter((x) => x.s !== null).sort((x, y) => y.s - x.s);
    const best = cand[0]?.n;
    e.similar = best ? { itemId: best.itemId, shopId: best.shopId, link: best.offerLink, loja: best.shopName, titulo: best.productName } : null;
    if (++feitos % 25 === 0) writeFileSync(CACHE, JSON.stringify(cache, null, 1));
    await new Promise((r) => setTimeout(r, 3000));
  }
  writeFileSync(CACHE, JSON.stringify(cache, null, 1));
  console.log(`similares consultados: ${feitos}`);
} else if (cmd === 'refinar') {
  // reavalia o que já está no cache com as regras atuais, sem chamar a API
  const cache = lerCache(); const porAsin = new Map(produtosAmazon().map((p) => [p.asin, p])); let ex = 0; let sm = 0;
  for (const [asin, e] of Object.entries(cache)) {
    const p = porAsin.get(asin); if (!p) continue;
    const fake = (a) => ({ productName: a.titulo, shopType: a.mall ? [1] : [2], sales: a.vendas ?? 100, ratingStar: a.nota ?? 5 });
    if (e.achou && avaliar(p, fake(e.achou)) === null) { e.achou = null; delete e.similar; ex++; }
    if (e.similar && avaliarSimilar(p, { ...fake({ titulo: e.similar.titulo, mall: false }), productName: e.similar.titulo }) === null) { e.similar = null; sm++; }
  }
  writeFileSync(CACHE, JSON.stringify(cache, null, 1));
  console.log(`exatos descartados: ${ex}; similares descartados: ${sm}`);
} else if (cmd === 'relatorio') {
  const c = Object.values(lerCache()); const ok = c.filter((x) => x.achou);
  console.log(`total ${c.length}; com correspondência ${ok.length}; sem ${c.length - ok.length}; loja oficial ${ok.filter((x) => x.achou.mall).length}; similares ${c.filter((x) => x.similar).length}`);
} else if (cmd === 'aplicar') {
  const cache = lerCache(); let arquivos = 0; let blocos = 0;
  for (const arq of listar()) {
    let txt = readFileSync(arq, 'utf8'); const orig = txt;
    const fm = txt.match(/^---\n([\s\S]*?)\n---/); if (!fm) continue;
    // percorre as linhas de asin no nível de produto (4 espaços) e insere o bloco logo abaixo
    const linhas = txt.split('\n'); const saida = []; let dentroProdutos = false; let produtoTemShopee = false;
    // marca produtos que já têm shopeeAlt ou são da Shopee
    const blocosProduto = []; let atual = null;
    linhas.forEach((l, i) => {
      if (/^produtos:\s*$/.test(l)) { dentroProdutos = true; return; }
      if (dentroProdutos && /^\S/.test(l)) dentroProdutos = false;
      if (!dentroProdutos) return;
      if (/^  - nome:/.test(l)) { atual = { ini: i, asinLinha: -1, asin: null, shopee: false }; blocosProduto.push(atual); }
      else if (atual) {
        const m = l.match(/^    asin:\s*"?([A-Z0-9]{10})"?\s*$/); if (m) { atual.asinLinha = i; atual.asin = m[1]; }
        if (/^    (shopeeAlt|shopee):/.test(l) || /^    loja:\s*"?shopee"?\s*$/.test(l)) atual.shopee = true;
      }
    });
    const inserir = new Map();
    for (const b of blocosProduto) {
      if (b.shopee || !b.asin || b.asinLinha < 0) continue;
      const e = cache[b.asin]; const a = e?.achou ?? e?.similar; if (!a) continue; const sim = !e.achou;
      inserir.set(b.asinLinha, ['    shopeeAlt:', `      itemId: ${a.itemId}`, `      shopId: ${a.shopId}`, `      link: ${JSON.stringify(a.link)}`, ...(a.loja ? [`      loja: ${JSON.stringify(a.loja.slice(0, 80))}`] : []), ...(sim ? ['      similar: true', `      titulo: ${JSON.stringify(a.titulo.slice(0, 150))}`] : [])]);
    }
    if (!inserir.size) continue;
    linhas.forEach((l, i) => { saida.push(l); if (inserir.has(i)) { saida.push(...inserir.get(i)); blocos++; } });
    writeFileSync(arq, saida.join('\n')); arquivos++;
  }
  console.log(`artigos alterados: ${arquivos}; botões da Shopee inseridos: ${blocos}`);
} else { console.error('Uso: buscar [--limite N] | aplicar | relatorio'); process.exit(1); }
