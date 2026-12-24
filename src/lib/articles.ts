import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import { ARTICLE_TYPES, SITE, amazonUrl } from '@/site.config';

export type Artigo = CollectionEntry<'artigos'>;
export type Categoria = CollectionEntry<'categorias'>;
export type Autor = CollectionEntry<'autores'>;
export type Produto = Artigo['data']['produtos'][number];

const isProd = import.meta.env.PROD;

/** Artigos por página nas listagens. */
export const PER_PAGE = 18;

/** Artigos publicados (sem rascunhos em produção), mais recentes primeiro. */
export async function getArtigos(filter?: (a: Artigo) => boolean): Promise<Artigo[]> {
  const all = await getCollection('artigos', ({ data }) => (isProd ? !data.rascunho : true));
  const list = filter ? all.filter(filter) : all;
  return list.sort((a, b) => (b.data.updatedDate ?? b.data.pubDate).valueOf() - (a.data.updatedDate ?? a.data.pubDate).valueOf());
}

/** Dias que o artigo em destaque da home fica no ar antes de trocar. */
export const DESTAQUE_DIAS = 5;

/**
 * Artigo em destaque da home: muda a cada 5 dias (janelas contadas desde 2026-01-01 UTC).
 * Só entram artigos publicados antes do início da janela, então novas publicações no meio dela
 * não trocam o destaque. A escolha é determinística (sem sorteio), em saltos fixos pela lista.
 */
export function destaqueDaHome(artigos: Artigo[], agora: Date = new Date()): Artigo | undefined {
  const DIA = 86_400_000;
  const janela = Math.floor((agora.getTime() - Date.UTC(2026, 0, 1)) / (DIA * DESTAQUE_DIAS));
  const inicio = Date.UTC(2026, 0, 1) + janela * DIA * DESTAQUE_DIAS;
  const pool = artigos
    .filter((a) => a.data.pubDate.valueOf() < inicio)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!pool.length) return artigos[0];
  return pool[(janela * 7919) % pool.length];
}

export async function getCategorias(): Promise<Categoria[]> {
  const cats = await getCollection('categorias');
  return cats.sort((a, b) => a.data.ordem - b.data.ordem || a.data.nome.localeCompare(b.data.nome, 'pt-BR'));
}

export async function getAutor(id: string): Promise<Autor> {
  const a = await getEntry('autores', id);
  if (!a) throw new Error(`Autor não encontrado: ${id}`);
  return a;
}

export async function getCategoria(id: string): Promise<Categoria> {
  const c = await getEntry('categorias', id);
  if (!c) throw new Error(`Categoria não encontrada: ${id}`);
  return c;
}

/** URL pública do artigo: /reviews/slug/, /comparativos/slug/, /melhores/slug/ */
export function articleUrl(a: Artigo): string {
  return `/${ARTICLE_TYPES[a.data.tipo].slug}/${a.id}/`;
}

export function categoriaUrl(id: string, sub?: string): string {
  return sub ? `/categoria/${id}/${sub}/` : `/categoria/${id}/`;
}

export function autorUrl(id: string): string {
  return `/autores/${id}/`;
}

export function tipoUrl(tipo: keyof typeof ARTICLE_TYPES): string {
  return `/${ARTICLE_TYPES[tipo].slug}/`;
}

export function produtoUrl(p: Produto): string {
  if (p.loja === 'shopee') return p.shopee!.link;
  return p.url ?? amazonUrl(p.asin!);
}

/** Identificador estável do produto (ASIN na Amazon, itemId na Shopee). */
export function produtoId(p: Produto): string {
  return p.loja === 'shopee' ? String(p.shopee!.itemId) : p.asin!;
}

/** Botão extra de compra na Shopee (mesmo produto), quando o produto principal é da Amazon e há `shopeeAlt`. */
export function produtoAlt(p: Produto): { url: string; id: string; loja: string; similar: boolean; rotulo: string; nota: string } | null {
  if (p.loja === 'shopee' || !p.shopeeAlt) return null;
  const similar = p.shopeeAlt.similar === true;
  return {
    url: p.shopeeAlt.link, id: String(p.shopeeAlt.itemId), loja: 'Shopee', similar,
    rotulo: similar ? 'Ver opção similar na Shopee' : 'Comprar agora na Shopee',
    nota: similar ? `Este modelo exato não foi encontrado na Shopee. Esta é uma opção similar${p.shopeeAlt.titulo ? `: ${p.shopeeAlt.titulo}` : ''}.` : '',
  };
}

/** Nome da loja do botão de compra. */
export function lojaNome(p: Produto): string {
  return p.loja === 'shopee' ? 'Shopee' : 'Amazon';
}

/**
 * Produto em destaque do artigo (caixas de compra, barra lateral e barra fixa do celular).
 * Em artigos com mais de um produto, alterna toda semana entre os que ficaram a até 0,5 ponto da maior nota,
 * para testar qual tem mais chance de clique sem destacar um produto pior. Estável dentro de cada semana.
 */
export function produtoDestaque(artigo: Artigo, ordenados: Produto[]): Produto {
  const editor = ordenados.find((p) => p.selo === 'escolha-do-editor') ?? ordenados[0];
  if (ordenados.length < 2) return editor;
  const max = Math.max(...ordenados.map((p) => p.nota));
  const candidatos = ordenados.filter((p) => p.nota >= max - 0.5);
  if (candidatos.length < 2) return editor;
  const semana = Math.floor(Date.now() / (7 * 24 * 3600 * 1000));
  let h = 0;
  for (const c of artigo.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return candidatos[(h + semana) % candidatos.length];
}

export function absoluteUrl(path: string): string {
  return new URL(path, SITE.url).toString();
}

/** Tempo de leitura estimado em minutos (200 palavras/min). */
export function readingTime(body: string | undefined, extraWords = 0): number {
  const words = (body ?? '').trim().split(/\s+/).filter(Boolean).length + extraWords;
  return Math.max(1, Math.round(words / 200));
}

export function formatDate(d: Date, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }): string {
  // Datas do frontmatter são "só data" (meia-noite UTC): formatamos em UTC para não voltar um dia no fuso de Brasília.
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', ...opts }).format(d);
}

export function isoDate(d: Date): string {
  return d.toISOString();
}

/** Nota 0-10 → 0-5 estrelas com meia estrela. */
export function toStars(nota: number): { full: number; half: boolean; empty: number } {
  const stars = Math.round((nota / 2) * 2) / 2; // arredonda a 0.5
  const full = Math.floor(stars);
  const half = stars - full >= 0.5;
  return { full, half, empty: 5 - full - (half ? 1 : 0) };
}

export function notaLabel(nota: number): string {
  if (nota >= 9) return 'Excelente';
  if (nota >= 8) return 'Muito bom';
  if (nota >= 7) return 'Bom';
  if (nota >= 6) return 'Razoável';
  if (nota >= 5) return 'Mediano';
  return 'Fraco';
}

export function formatNota(nota: number): string {
  return nota.toFixed(1).replace('.', ',');
}

/** Artigos relacionados: mesma subcategoria > mesma categoria > tags em comum. */
export function relatedArticles(current: Artigo, all: Artigo[], limit = 4): Artigo[] {
  const score = (a: Artigo) => {
    if (a.id === current.id) return -1;
    let s = 0;
    if (a.data.categoria.id === current.data.categoria.id) s += 2;
    if (a.data.subcategoria === current.data.subcategoria) s += 3;
    if (a.data.tipo !== current.data.tipo) s += 1; // diversifica formatos
    s += a.data.tags.filter((t) => current.data.tags.includes(t)).length;
    if (current.data.relacionados.includes(a.id)) s += 10;
    return s;
  };
  return all
    .map((a) => ({ a, s: score(a) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s)
    .slice(0, limit)
    .map((x) => x.a);
}

/** Paginação simples. */
export function paginate<T>(items: T[], page: number, perPage: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(Math.max(1, page), totalPages);
  const start = (current - 1) * perPage;
  return { items: items.slice(start, start + perPage), current, totalPages, total: items.length };
}

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
