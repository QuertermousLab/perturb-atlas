// Perturb viewer: one CRISPR screen (enhancer TAP-seq or Perturb-seq), read from static files.
// Adapted from QuertermousLab/omics-studio hub/web/src/crispr-page.ts, without the hub's sign-in, workspaces,
// data manager, Genome Canvas and single-cell viewer links.
import { fetchOk, geneLinks, loadTests, PerturbSeq, region, SIGNIFICANT, ucscDb, ucscURL, type Test } from './data';
import { css, Scatter } from './plots';

interface Screen {
  id: string; kind: 'enhancer' | 'perturbseq'; title: string; species?: string; assembly?: string; cell?: string;
  /** the screen's data folder URL (of the analysis shown) */
  base: string;
  /** alternative analyses of the same screen, each with its own data folder; the first is the default */
  analyses: { id: string; label: string; base: string; method: string; note: string }[];
  /** PerturbNMF program effects of each target, the program viewer page and the program names */
  programs?: { data: string; viewer: string; fdr: number; names: { id: number; name: string; category: string }[] };
}
/** programs.json: per target, [program, log2FC, -log10 FDR] at FDR < fdr, strongest first */
interface ProgramEffects { fdr: number; targets: Record<string, [number, number, number][]> }

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(`[data-${s}]`)!;
const params = new URLSearchParams(location.search);
const C = { get down() { return css('--down'); }, get up() { return css('--up'); }, get ns() { return css('--ns'); } };
const screen = JSON.parse(document.getElementById('screen-config')!.textContent!) as Screen;
// the analysis shown (?a=<id>); switching reloads the page with the same target and gene
const analysis = screen.analyses.find((a) => a.id === params.get('a')) ?? screen.analyses[0];
screen.base = analysis.base;
document.querySelectorAll<HTMLButtonElement>('[data-analysis]').forEach((b) => {
  b.classList.toggle('on', b.dataset.analysis === analysis.id);
  b.onclick = () => {
    if (b.dataset.analysis === analysis.id) return;
    b.dataset.analysis === screen.analyses[0].id ? params.delete('a') : params.set('a', b.dataset.analysis!);
    location.search = params.toString();
  };
});
document.querySelector('[data-method]')?.replaceChildren(analysis.method);
document.querySelector('[data-analysis-note]')?.replaceChildren(analysis.note);
const plotA = new Scatter($<HTMLCanvasElement>('plot-a'), $('tip-a'));
const plotB = new Scatter($<HTMLCanvasElement>('plot-b'), $('tip-b'));

/** a P value stored as -log10 P */
const p10 = (nlog: number) => { const p = 10 ** -nlog; return nlog >= 300 ? '< 1e-300' : p >= 0.001 ? p.toPrecision(2) : p.toExponential(1); };
const lfc = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
const setUrl = (k: string, v: string | null) => {
  v ? params.set(k, v) : params.delete(k);
  history.replaceState(null, '', `?${params}`);
};
const fail = (html: string) => { $('msg').innerHTML = html; $('msg').hidden = false; };
/** CSV text with quoting; numbers with 7 significant digits (values are stored as 32-bit floats) */
const csv = (header: string[], rows: (string | number | boolean | null | undefined)[][]) =>
  [header, ...rows].map((r) => r.map((v) => {
    const t = v == null ? '' : typeof v === 'number' && !Number.isInteger(v) ? String(+v.toPrecision(7)) : String(v);
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  }).join(',')).join('\n') + '\n';
const pOf = (nlog: number) => 10 ** -nlog;

/** A table's sort: the column key and its direction ('' = the table's own order). */
type Sort = { key: string; desc: boolean };
const th = (label: string, key: string, s: Sort, title: string) =>
  `<th class="cx-sort" data-sort="${key}" aria-sort="${s.key === key ? (s.desc ? 'descending' : 'ascending') : 'none'}" title="${esc(title)}">${label}`
  + `<span class="cx-arrow">${s.key === key ? (s.desc ? '▼' : '▲') : ''}</span></th>`;
const resort = (e: Event, s: Sort, firstDesc: Record<string, boolean>) => {
  const key = (e.target as HTMLElement).closest<HTMLElement>('th[data-sort]')?.dataset.sort;
  if (!key) return false;
  s.desc = s.key === key ? !s.desc : firstDesc[key] ?? false;
  s.key = key;
  return true;
};
/** `items` sorted by `value` (stable; missing values last in both directions; names compared naturally). */
function sortBy<T>(items: T[], value: (x: T) => number | string | null | undefined, desc: boolean): T[] {
  const missing = (v: unknown) => v == null || (typeof v === 'number' && Number.isNaN(v));
  return items.map((x, i) => ({ x, i, v: value(x) })).sort((a, b) => {
    if (missing(a.v) || missing(b.v)) return missing(a.v) === missing(b.v) ? a.i - b.i : missing(a.v) ? 1 : -1;
    const c = typeof a.v === 'string' ? a.v.localeCompare(String(b.v), undefined, { numeric: true, sensitivity: 'base' }) : (a.v as number) - (b.v as number);
    return (desc ? -c : c) || a.i - b.i;
  }).map((o) => o.x);
}
const save = (text: string, name: string) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const ext = (href: string, label: string, title = '') =>
  `<a class="btn btn--light btn--sm" href="${esc(href)}" target="_blank" rel="noopener"${title ? ` title="${esc(title)}"` : ''}>${label} ↗</a>`;
const linkButtons = (gene: string) => {
  const l = geneLinks(gene, screen.species, screen.assembly);
  return ext(l.browser, `${esc(gene)} in UCSC`, 'UCSC Genome Browser') + ext(l.gene.url, `${esc(gene)} in ${l.gene.label}`);
};

// ============================================================= enhancer screens

async function enhancer() {
  const tests = await loadTests(screen.base);
  const key = (t: Test) => (t.chrom ? `${t.chrom}:${t.start + 1}-${t.end}` : t.element ?? t.set);
  let shown: Test[] = [], selected: string | null = params.get('t');
  const sort: Sort = { key: '', desc: false };  // '' = strongest first (P value)
  const sortValue: Record<string, (t: Test) => number | string> = {
    element: key, gene: (t) => t.gene, lfc: (t) => t.log2fc, fdr: (t) => -t.nlog10padj,
  };
  $<HTMLInputElement>('q').placeholder = 'Gene, enhancer or chr:start-end';
  $('title-a').textContent = 'All enhancer–gene tests';
  $('hint-a').textContent = 'log2 fold change of the gene after CRISPRi of the enhancer · click a point';

  const matches = (t: Test, q: string) => {
    if (!q) return true;
    const m = q.replace(/,/g, '').match(/^(chr\w+):(\d+)-(\d+)$/i);
    if (m) return t.chrom === m[1] && t.end > +m[2] && t.start < +m[3];
    const s = q.toLowerCase();
    return t.gene.toLowerCase() === s || t.gene.toLowerCase().startsWith(s) || key(t).includes(s) || t.set.toLowerCase().includes(s);
  };

  function render() {
    const q = $<HTMLInputElement>('q').value.trim(), sig = $<HTMLInputElement>('sig').checked;
    shown = tests.filter((t) => (!sig || t.significant) && matches(t, q)).sort((a, b) => b.nlog10p - a.nlog10p);
    if (sort.key) shown = sortBy(shown, sortValue[sort.key], sort.desc);
    $('count').textContent = `${shown.length.toLocaleString()} of ${tests.length.toLocaleString()} tests · ${shown.filter((t) => t.significant).length} significant (FDR < 0.1)`;
    $('table').innerHTML = `<thead><tr>${th('Enhancer', 'element', sort, 'Sort by enhancer')}${th('Gene', 'gene', sort, 'Sort by gene')}${
      th('log2FC', 'lfc', sort, 'Sort by log2 fold change')}${th('FDR', 'fdr', sort, 'Sort by FDR')}</tr></thead><tbody>${shown.slice(0, 400).map((t, i) =>
      `<tr data-i="${i}" class="${key(t) === selected ? 'on' : ''}${t.significant ? ' sig' : ''}"><td><span class="mono">${esc(key(t))}</span><br><span class="muted">${esc(t.set)}</span></td>
        <td><b>${esc(t.gene)}</b></td><td>${lfc(t.log2fc)}</td><td>${p10(t.nlog10padj)}</td></tr>`).join('')}</tbody>`;
    const sel = new Set(shown.map((t, i) => (key(t) === selected ? i : -1)).filter((i) => i >= 0));
    const top = new Set(shown.map((t, i) => [t, i] as const).filter(([t]) => t.significant).slice(0, 10).map(([, i]) => i));
    plotA.set({
      x: shown.map((t) => t.log2fc), y: shown.map((t) => t.nlog10p),
      color: (i) => (shown[i].significant ? (shown[i].log2fc < 0 ? C.down : C.up) : C.ns),
      label: (i) => `${shown[i].gene} ← ${key(shown[i])} · log2FC ${lfc(shown[i].log2fc)} · FDR ${p10(shown[i].nlog10padj)}`,
      highlight: sel, named: top, name: (i) => shown[i].gene,
      xLabel: 'log2 fold change', yLabel: '−log10 P', xLines: [0],
    });
    detail();
  }

  function detail() {
    const rows = tests.filter((t) => key(t) === selected);
    if (!rows.length) { $('detail').innerHTML = '<p class="muted">Select an enhancer–gene test in the table or the plot.</p>'; return; }
    const t = rows[0], pad = 150_000;
    const db = ucscDb(screen.assembly, screen.species);
    const view = t.chrom ? ucscURL(db, region(t.chrom, Math.max(0, t.start - pad), t.end + pad), [region(t.chrom, t.start, t.end)]) : '';
    $('detail').innerHTML = `<h3>Enhancer <span class="mono">${esc(key(t))}</span></h3>
      <p class="muted">${[t.set, `${t.guides} guides`, t.chrom ? `${(t.end - t.start).toLocaleString()} bp` : '', screen.cell ?? ''].filter(Boolean).map(esc).join(' · ')}</p>
      <div class="cx-scroll"><table class="table"><thead><tr><th>Gene tested</th><th>log2FC</th><th>P</th><th>FDR</th><th></th></tr></thead><tbody>
      ${rows.sort((a, b) => b.nlog10p - a.nlog10p).map((r) => `<tr class="${r.significant ? 'sig' : ''}"><td><b>${esc(r.gene)}</b></td><td>${lfc(r.log2fc)}</td>
        <td>${p10(r.nlog10p)}</td><td>${p10(r.nlog10padj)}</td><td>${r.significant ? '<span class="chip chip--red">significant</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="btns">${view ? ext(view, 'Open ±150 kb in UCSC', `${region(t.chrom, t.start, t.end)} highlighted`) : ''}
        ${linkButtons(rows.find((r) => r.significant)?.gene ?? t.gene)}
        <button type="button" class="btn btn--light btn--sm" data-csv-element>Download (CSV)</button></div>`;
  }

  const testRow = (t: Test) => [key(t), t.chrom || '', t.chrom ? t.start + 1 : '', t.chrom ? t.end : '', t.set, t.gene, t.geneId, t.log2fc,
    pOf(t.nlog10p), pOf(t.nlog10padj), t.significant, t.guides];
  const testHeader = ['element', 'chrom', 'start', 'end', 'set', 'gene', 'gene_id', 'log2fc', 'p_value', 'adj_p_value', 'significant', 'guides'];
  $('export').onclick = () => {
    const q = $<HTMLInputElement>('q').value.trim(), filtered = q || $<HTMLInputElement>('sig').checked;
    save(csv(testHeader, shown.map(testRow)), `${screen.id}_tests${filtered ? '_filtered' : ''}.csv`);
  };
  $('detail').addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('[data-csv-element]') || !selected) return;
    save(csv(testHeader, tests.filter((t) => key(t) === selected).map(testRow)), `${screen.id}_${selected.replace(/[^\w.-]+/g, '_')}.csv`);
  });
  const select = (t: Test | undefined) => { selected = t ? key(t) : null; setUrl('t', selected); render(); };
  $('table').onclick = (e) => {
    if (resort(e, sort, {})) return render();
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-i]');
    if (tr) select(shown[+tr.dataset.i!]);
  };
  plotA.onClick = (i) => i != null && select(shown[i]);
  $<HTMLInputElement>('q').oninput = render;
  $<HTMLInputElement>('sig').onchange = render;
  if (params.get('g')) $<HTMLInputElement>('q').value = params.get('g')!;
  render();
}

// ============================================================= Perturb-seq screens

async function perturbseq() {
  const ps = await new PerturbSeq(screen.base).load();
  const progs = screen.programs;
  const progData: Promise<ProgramEffects | null> = progs ? fetchOk(progs.data).then((r) => r.json()).catch(() => null) : Promise.resolve(null);
  const progName = new Map((progs?.names ?? []).map((p) => [p.id, p]));
  const T = ps.targets, deg = (i: number) => T[i].up + T[i].down;
  let order: number[] = [], current = Math.max(0, T.findIndex((t) => t.name === params.get('t')));
  const listSort: Sort = { key: 'deg', desc: true }, degSort: Sort = { key: 'fdr', desc: false };
  const listValue: Record<string, (i: number) => number | string | undefined> = {
    name: (i) => T[i].name, kd: (i) => T[i].knockdown?.log2fc, deg,
  };
  if (!params.get('t')) current = T.map((_, i) => i).sort((a, b) => deg(b) - deg(a))[0];
  $<HTMLInputElement>('q').placeholder = 'Target gene';
  $('sig-label').textContent = 'Knockdown confirmed only';
  $('panel-b').hidden = false;
  $('title-a').textContent = 'Targets ranked by number of affected genes';
  $('hint-a').textContent = 'genes with FDR < 0.1 · colored = target knockdown confirmed · click a point';

  function renderList() {
    const q = $<HTMLInputElement>('q').value.trim().toLowerCase(), sig = $<HTMLInputElement>('sig').checked;
    order = sortBy(T.map((_, i) => i).filter((i) => (!q || T[i].name.toLowerCase().startsWith(q)) && (!sig || T[i].knockdown?.significant)),
      listValue[listSort.key], listSort.desc);
    $('count').textContent = `${order.length} of ${T.length} targets · ${ps.genes.length.toLocaleString()} readout genes`;
    $('table').innerHTML = `<thead><tr>${th('Target', 'name', listSort, 'Sort by target gene')}${
      th('Knockdown', 'kd', listSort, 'Sort by knockdown log2 fold change (targets not tested last)')}${
      th('↓ / ↑ genes', 'deg', listSort, 'Sort by the number of affected genes (down + up)')}</tr></thead><tbody>${order.map((i) => {
      const t = T[i], k = t.knockdown;
      return `<tr data-i="${i}" class="${i === current ? 'on' : ''}"><td><b>${esc(t.name)}</b></td>
        <td>${k ? `${lfc(k.log2fc)} ${k.significant ? '✓' : '<span class="muted">n.s.</span>'}` : '—'}</td>
        <td>${t.down} / ${t.up}</td></tr>`;
    }).join('')}</tbody>`;
    const rank = [...order].sort((a, b) => deg(b) - deg(a));
    const pos = new Map(rank.map((ti, r) => [ti, r]));
    plotA.set({
      x: rank.map((_, r) => r + 1), y: rank.map((ti) => deg(ti)), yLog: true,
      color: (r) => (T[rank[r]].knockdown?.significant ? C.down : C.ns),
      label: (r) => { const t = T[rank[r]]; return `${t.name} · ${t.down} down, ${t.up} up · knockdown ${t.knockdown ? lfc(t.knockdown.log2fc) : '—'}`; },
      highlight: new Set(pos.has(current) ? [pos.get(current)!] : []),
      named: new Set(rank.slice(0, 8).map((_, r) => r)), name: (r) => T[rank[r]].name,
      xLabel: 'Target rank', yLabel: 'Affected genes (FDR < 0.1)',
    });
    plotA.onClick = (r) => r != null && selectTarget(rank[r]);
  }

  async function renderTarget() {
    const t = T[current];
    $('title-b').textContent = `${t.name} knockdown: effect on every readout gene`;
    const e = await ps.effectsOfTarget(current);
    if (T[current] !== t) return;
    const find = $<HTMLInputElement>('find').value.trim().toLowerCase();
    const self = ps.geneIndex(t.name);
    const hl = new Set<number>();
    for (let k = 0; k < e.index.length; k++) {
      const g = ps.genes[e.index[k]].toLowerCase();
      if (e.index[k] === self || (find && g === find)) hl.add(k);
    }
    const named = new Set<number>();
    for (let k = 0; k < e.index.length && named.size < 12; k++) if (e.nlog10padj[k] >= SIGNIFICANT) named.add(k);
    plotB.set({
      x: e.log2fc, y: e.nlog10p,
      color: (k) => (e.nlog10padj[k] >= SIGNIFICANT ? (e.log2fc[k] < 0 ? C.down : C.up) : C.ns),
      label: (k) => `${ps.genes[e.index[k]]} · log2FC ${lfc(e.log2fc[k])} · FDR ${p10(e.nlog10padj[k])}`,
      highlight: hl, named, name: (k) => ps.genes[e.index[k]],
      xLabel: 'log2 fold change', yLabel: '−log10 P', xLines: [0],
    });
    plotB.onClick = (k) => k != null && lookupGene(ps.genes[e.index[k]]);

    let sig: number[] = [];
    for (let k = 0; k < e.index.length; k++) if (e.nlog10padj[k] >= SIGNIFICANT) sig.push(k);
    const degValue: Record<string, (k: number) => number | string> = {
      gene: (k) => ps.genes[e.index[k]], lfc: (k) => e.log2fc[k], fdr: (k) => -e.nlog10padj[k],
    };
    sig = sortBy(sig, degValue[degSort.key], degSort.desc);
    const programHtml = progs ? programsOf(t.name, await progData) : '';
    if (T[current] !== t) return;
    const kd = t.knockdown;
    $('detail').innerHTML = `<h3>${esc(t.name)}</h3>
      <p class="muted">guides at <span class="mono">${esc(t.chrom)}:${(t.start + 1).toLocaleString()}-${t.end.toLocaleString()}</span> · ${t.guides} guides ·
        knockdown ${kd ? `log2FC ${lfc(kd.log2fc)}, FDR ${p10(kd.nlog10padj)} ${kd.significant ? '(confirmed)' : '(not significant)'}` : 'not tested'} ·
        ${t.tested.toLocaleString()} readout genes tested</p>
      <div class="btns">${linkButtons(t.name)}<button type="button" class="btn btn--light btn--sm" data-csv>Download all ${t.tested.toLocaleString()} results (CSV)</button></div>
      <h4>${sig.length} affected genes (FDR < 0.1)</h4>
      ${sig.length ? `<div class="cx-table cx-table--short"><table class="table" data-deg><thead><tr>${th('Gene', 'gene', degSort, 'Sort by gene')}${
        th('log2FC', 'lfc', degSort, 'Sort by log2 fold change')}${th('FDR', 'fdr', degSort, 'Sort by FDR')}</tr></thead><tbody>
        ${sig.slice(0, 200).map((k) => `<tr data-g="${esc(ps.genes[e.index[k]])}"><td><b>${esc(ps.genes[e.index[k]])}</b></td><td>${lfc(e.log2fc[k])}</td><td>${p10(e.nlog10padj[k])}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">None at FDR < 0.1.</p>'}${programHtml}`;
    $('detail').querySelector<HTMLElement>('[data-csv]')!.onclick = () => {
      const ids = ps.geneIds.length > 0;
      save(csv(['gene', ...(ids ? ['gene_id'] : []), 'log2fc', 'p_value', 'adj_p_value', 'significant'], Array.from({ length: e.index.length }, (_, k) =>
        [ps.genes[e.index[k]], ...(ids ? [ps.geneIds[e.index[k]]] : []), e.log2fc[k], pOf(e.nlog10p[k]), pOf(e.nlog10padj[k]), e.nlog10padj[k] >= SIGNIFICANT])),
        `${screen.id}_${t.name}.csv`);
    };
    $('detail').querySelector('[data-deg]')?.addEventListener('click', (ev) => {
      if (resort(ev, degSort, { lfc: false })) { renderTarget(); return; }
      const g = (ev.target as HTMLElement).closest<HTMLElement>('tr[data-g]')?.dataset.g;
      if (g) lookupGene(g);
    });
  }

  /** The PerturbNMF programs a target changes, each linked to its page in the program viewer. */
  function programsOf(target: string, data: ProgramEffects | null) {
    if (!progs) return '';
    const head = `<h4>Gene programs changed <span class="muted">· PerturbNMF (K = ${progs.names.length || 50}), MAST, FDR < ${progs.fdr}</span></h4>`;
    if (!data) return `${head}<p class="muted">Program results could not be loaded.</p>`;
    const rows = data.targets[target] ?? [];
    if (!rows.length) return `${head}<p class="muted">No program changes at FDR < ${progs.fdr}.</p>`;
    const max = Math.max(...rows.map((r) => Math.abs(r[1])), 0.01);
    return `${head}<p class="muted">${rows.length} of ${progs.names.length || 50} programs · click a program to open it in the program explorer</p>
      <div class="cx-scroll"><table class="table cx-bars cx-programs"><tbody>${rows.map(([id, v, nlog]) => {
        const p = progName.get(id), w = (Math.abs(v) / max) * 50;
        return `<tr><td class="pname"><a href="${esc(`${progs.viewer}#program-${id}`)}" target="_blank" rel="noopener" title="Open program ${id} in the PerturbNMF program explorer">
            <span class="pid">P${id}</span>${esc(p?.name ?? `Program ${id}`)} ↗</a>${p?.category ? `<small>${esc(p.category)}</small>` : ''}</td>
          <td class="bar"><span style="${v < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%`};background:${v < 0 ? C.down : C.up}"></span></td>
          <td>${lfc(v)}</td><td>${p10(nlog)}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  async function lookupGene(gene: string) {
    const gi = ps.geneIndex(gene);
    const box = $('lookup');
    box.hidden = false;
    if (gi < 0) { box.innerHTML = `<h3>${esc(gene)}</h3><p class="muted">Not a readout gene in this screen.</p>`; return; }
    setUrl('g', ps.genes[gi]);
    $<HTMLInputElement>('find').value = ps.genes[gi];
    renderTarget();
    const e = await ps.effectsOnGene(gi);
    const n = e.index.length, top = Math.min(n, 30);
    const max = Math.max(...Array.from(e.log2fc.slice(0, top), Math.abs), 0.01);
    const nsig = Array.from(e.nlog10padj).filter((v) => v >= SIGNIFICANT).length;
    box.innerHTML = `<h3>Which perturbations change ${esc(ps.genes[gi])}?</h3>
      <p class="muted">${nsig} of ${n.toLocaleString()} targets change it at FDR < 0.1 · strongest ${top} shown · click a target</p>
      <div class="btns">${linkButtons(ps.genes[gi])}<button type="button" class="btn btn--light btn--sm" data-csv-gene>Download all ${n.toLocaleString()} results (CSV)</button></div>
      <div class="cx-scroll"><table class="table cx-bars"><tbody>${Array.from({ length: top }, (_, k) => {
        const t = T[e.index[k]], v = e.log2fc[k], sigk = e.nlog10padj[k] >= SIGNIFICANT, w = (Math.abs(v) / max) * 50;
        return `<tr data-t="${e.index[k]}"><td><b>${esc(t.name)}</b></td>
          <td class="bar"><span style="${v < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%`};background:${sigk ? (v < 0 ? C.down : C.up) : C.ns}"></span></td>
          <td>${lfc(v)}</td><td>${p10(e.nlog10padj[k])}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    box.querySelector<HTMLElement>('[data-csv-gene]')!.onclick = () => save(csv(['target', 'log2fc', 'p_value', 'adj_p_value', 'significant'],
      Array.from({ length: n }, (_, k) => [T[e.index[k]].name, e.log2fc[k], pOf(e.nlog10p[k]), pOf(e.nlog10padj[k]), e.nlog10padj[k] >= SIGNIFICANT])),
      `${screen.id}_perturbations_changing_${ps.genes[gi]}.csv`);
    box.querySelector('tbody')!.addEventListener('click', (ev) => {
      const ti = (ev.target as HTMLElement).closest<HTMLElement>('tr[data-t]')?.dataset.t;
      if (ti) selectTarget(+ti);
    });
  }

  $('export').onclick = () => {
    const q = $<HTMLInputElement>('q').value.trim(), filtered = q || $<HTMLInputElement>('sig').checked;
    save(csv(['target', 'gene_id', 'chrom', 'start', 'end', 'guides', 'knockdown_log2fc', 'knockdown_adj_p_value', 'knockdown_confirmed',
      'readout_genes_tested', 'genes_down', 'genes_up'], order.map((i) => {
      const t = T[i], k = t.knockdown;
      return [t.name, t.geneId, t.chrom, t.chrom ? t.start + 1 : '', t.chrom ? t.end : '', t.guides,
        k ? k.log2fc : '', k ? pOf(k.nlog10padj) : '', k ? k.significant : '', t.tested, t.down, t.up];
    })), `${screen.id}_targets${filtered ? '_filtered' : ''}.csv`);
  };

  function selectTarget(i: number) {
    current = i;
    setUrl('t', T[i].name);
    renderList();
    renderTarget();
  }

  $('table').onclick = (e) => {
    if (resort(e, listSort, { deg: true })) return renderList();
    const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-i]');
    if (tr) selectTarget(+tr.dataset.i!);
  };
  $<HTMLInputElement>('q').oninput = renderList;
  $<HTMLInputElement>('sig').onchange = renderList;
  $<HTMLInputElement>('find').addEventListener('keydown', (e) => { if (e.key === 'Enter') lookupGene((e.target as HTMLInputElement).value); });
  renderList();
  await renderTarget();
  if (params.get('g')) lookupGene(params.get('g')!);
}

// ============================================================= start

$<HTMLSelectElement>('screen').onchange = (e) => { location.href = (e.target as HTMLSelectElement).value; };
(screen.kind === 'enhancer' ? enhancer() : perturbseq())
  .then(() => { $('msg').hidden = true; })
  .catch((e) => fail(`${esc((e as Error).message)}<br><span class="muted">Try reloading the page.</span>`));
