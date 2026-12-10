// CRISPR screen results in the Omics Canvas viewer format (QuertermousLab/omics-studio hub/converters), read as
// static files: tests.json (enhancer screens) or targets.json + de/bygene .bin/.idx (Perturb-seq), the .bin files by
// HTTP range request. Adapted from omics-studio hub/web/src/crispr/data.ts.

/** One enhancer–gene test (TAP-seq). p values as -log10. */
export interface Test {
  chrom: string; start: number; end: number; gene: string; geneId: string; log2fc: number;
  nlog10p: number; nlog10padj: number; significant: boolean; set: string; guides: number;
  /** element name, used when the element has no coordinates */
  element?: string;
}

export interface Target {
  name: string; geneId: string; chrom: string; start: number; end: number; guides: number;
  knockdown: { log2fc: number; nlog10padj: number; significant: boolean } | null;
  tested: number; up: number; down: number;
}

/** Rows of a Perturb-seq block: the other side's index, log2FC, -log10 p, -log10 adj p. */
export interface Effects { index: Uint32Array; log2fc: Float32Array; nlog10p: Float32Array; nlog10padj: Float32Array }

export const SIGNIFICANT = 1; // -log10(0.1): FDR (SCEPTRE adjusted P) < 0.1

export async function fetchOk(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`Could not load ${url.split('/').slice(-2).join('/')} (HTTP ${res.status})`);
  return res;
}

export async function fetchRange(url: string, start: number, length: number): Promise<ArrayBuffer> {
  const res = await fetchOk(url, { headers: { range: `bytes=${start}-${start + length - 1}` } });
  const buf = await res.arrayBuffer();
  // a server that ignores Range sends the whole file
  return res.status === 200 && buf.byteLength > length ? buf.slice(start, start + length) : buf;
}

export async function loadTests(base: string): Promise<Test[]> {
  const t = await fetchOk(`${base}/tests.json`).then((r) => r.json()) as { columns: string[]; rows: unknown[][] };
  return t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])) as unknown as Test);
}

export class PerturbSeq {
  genes: string[] = [];
  /** Ensembl ids of the readout genes when the source named them by id ('' where unknown) */
  geneIds: string[] = [];
  targets: Target[] = [];
  private idx: Record<'de' | 'bygene', Float64Array> = { de: new Float64Array(0), bygene: new Float64Array(0) };
  private cache = new Map<string, Promise<Effects>>();

  /** base: the screen's data folder URL */
  constructor(readonly base: string) {}

  async load() {
    const [t, de, bygene] = await Promise.all([
      fetchOk(`${this.base}/targets.json`).then((r) => r.json()),
      fetchOk(`${this.base}/de.idx`).then((r) => r.arrayBuffer()),
      fetchOk(`${this.base}/bygene.idx`).then((r) => r.arrayBuffer()),
    ]);
    this.genes = t.genes;
    this.geneIds = t.geneIds ?? [];
    this.targets = t.targets;
    this.idx = { de: new Float64Array(de), bygene: new Float64Array(bygene) };
    return this;
  }

  private block(file: 'de' | 'bygene', i: number): Promise<Effects> {
    const key = `${file}:${i}`;
    let p = this.cache.get(key);
    if (!p) {
      const [offset, rows] = [this.idx[file][i * 2], this.idx[file][i * 2 + 1]];
      p = (rows ? fetchRange(`${this.base}/${file}.bin`, offset, rows * 16) : Promise.resolve(new ArrayBuffer(0))).then((buf) => {
        const u = new Uint32Array(buf), f = new Float32Array(buf), n = buf.byteLength / 16;
        const e: Effects = { index: new Uint32Array(n), log2fc: new Float32Array(n), nlog10p: new Float32Array(n), nlog10padj: new Float32Array(n) };
        for (let k = 0; k < n; k++) { e.index[k] = u[k * 4]; e.log2fc[k] = f[k * 4 + 1]; e.nlog10p[k] = f[k * 4 + 2]; e.nlog10padj[k] = f[k * 4 + 3]; }
        return e;
      });
      p.catch(() => this.cache.delete(key));
      this.cache.set(key, p);
    }
    return p;
  }

  /** Every readout gene tested for one target (strongest first); index = gene. */
  effectsOfTarget(target: number) { return this.block('de', target); }

  /** Every target tested for one readout gene (strongest first); index = target. */
  effectsOnGene(gene: number) { return this.block('bygene', gene); }

  geneIndex(symbol: string) {
    const s = symbol.trim().toLowerCase();
    return this.genes.findIndex((g) => g.toLowerCase() === s);
  }
}

/** UCSC Genome Browser database for a screen's assembly. */
export function ucscDb(assembly: string | undefined, species: string | undefined) {
  const a = (assembly ?? '').toLowerCase().replace(/\.p\d+$/, '');
  const ids: Record<string, string> = { grch38: 'hg38', hg38: 'hg38', grch37: 'hg19', hg19: 'hg19', grcm39: 'mm39', mm39: 'mm39', grcm38: 'mm10', mm10: 'mm10' };
  return ids[a] ?? (species === 'Mouse' ? 'mm39' : 'hg38');
}

/** BED-style element (0-based start) → 1-based region text */
export const region = (chrom: string, start: number, end: number) =>
  `${/^chr/i.test(chrom) || !/^(\d+|[XYM]|MT)$/i.test(chrom) ? chrom : `chr${chrom}`}:${Math.max(1, start + 1)}-${end}`;

/** UCSC Genome Browser at a gene or region, optionally with regions highlighted. */
export function ucscURL(db: string, position: string, highlight: string[] = []) {
  const q = new URLSearchParams({ db, position });
  if (highlight.length) q.set('highlight', highlight.map((h) => `${db}.${h}#ffd6db`).join('|'));
  return `https://genome.ucsc.edu/cgi-bin/hgTracks?${q}`;
}

/** Gene pages outside the atlas: UCSC Genome Browser, and GeneCards (human) or MGI (mouse). */
export function geneLinks(gene: string, species: string | undefined, assembly: string | undefined) {
  const db = ucscDb(assembly, species);
  return {
    browser: ucscURL(db, gene),
    gene: species === 'Mouse'
      ? { label: 'MGI', url: `https://www.informatics.jax.org/searchtool/Search.do?query=${encodeURIComponent(gene)}` }
      : { label: 'GeneCards', url: `https://www.genecards.org/cgi-bin/carddisp.pl?gene=${encodeURIComponent(gene)}` },
  };
}
