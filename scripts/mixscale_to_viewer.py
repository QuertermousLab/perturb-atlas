#!/usr/bin/env python3
"""Convert per-target Mixscale results into the Perturb viewer format, next to an existing screen.

Input: a folder with one tab-separated file per target, named after the target gene, with the columns
    gene_ID  log2FC  beta_weight  p_weight  DE_method  p.adj
(on THOR: ~/baldar/SplitPool/Large/Markers/gene for the 971-gene HCASMC screen).

The log2FC column in these files is control vs perturbed, i.e. the opposite of the usual direction: the target's own
gene comes out positive in almost every file while its Mixscale beta_weight is negative. It is negated here so that
knockdown and down-regulated genes are negative, as in the SCEPTRE results. Rows whose log2FC is NA (a gene that is
undetected in the perturbed cells) are left out.

Target coordinates, guide counts and Ensembl ids are copied from the reference screen's targets.json, so both
analyses of the same screen line up in the viewer.

    python3 scripts/mixscale_to_viewer.py <mixscale folder> public/data/hcasmc-genome-scale-perturbseq \
        public/data/hcasmc-genome-scale-perturbseq-mixscale
"""
import csv
import json
import sys
from pathlib import Path

import numpy as np

FDR = 0.1
LOG10_MAX = 300.0


def nlog10(p):
    p = np.asarray(p, dtype=np.float64)
    with np.errstate(divide='ignore'):
        return np.minimum(-np.log10(np.clip(np.nan_to_num(p, nan=1.0), 0, 1)), LOG10_MAX).astype(np.float32)


def num(v):
    return None if v in ('', 'NA', 'NaN', 'nan') else float(v)


def main(src: Path, ref: Path, out: Path):
    ref_targets = json.loads((ref / 'targets.json').read_text())
    ref_by_name = {t['name']: t for t in ref_targets['targets']}
    ref_gene_id = dict(zip(ref_targets['genes'], ref_targets.get('geneIds') or []))

    files = sorted(p for p in src.iterdir() if p.is_file() and not p.name.startswith('.'))
    names = [p.name for p in files]
    missing = sorted(set(ref_by_name) - set(names))
    if missing:
        print(f'  note: {len(missing)} reference targets have no Mixscale file: {", ".join(missing[:10])}')

    rows = []  # (target, gene, log2fc, p, padj)
    dropped = 0
    for t, path in enumerate(files):
        with path.open() as f:
            for r in csv.DictReader(f, delimiter='\t'):
                lfc = num(r['log2FC'])
                if lfc is None:
                    dropped += 1
                    continue
                rows.append((t, r['gene_ID'], -lfc, num(r['p_weight']), num(r['p.adj'])))
    print(f'  {len(files)} targets, {len(rows):,} rows ({dropped} with log2FC NA left out)')

    genes = sorted({r[1] for r in rows})
    gene_ix = {g: i for i, g in enumerate(genes)}
    t_ix = np.fromiter((r[0] for r in rows), np.int64, len(rows))
    g_ix = np.fromiter((gene_ix[r[1]] for r in rows), np.int64, len(rows))
    lfc = np.fromiter((r[2] for r in rows), np.float64, len(rows))
    p = np.fromiter((np.nan if r[3] is None else r[3] for r in rows), np.float64, len(rows))
    q = np.fromiter((np.nan if r[4] is None else r[4] for r in rows), np.float64, len(rows))
    lp, lq = nlog10(p), nlog10(q)
    sig = np.nan_to_num(q, nan=1.0) < FDR

    targets = []
    for t, name in enumerate(names):
        sel = t_ix == t
        own = np.flatnonzero(sel & (g_ix == gene_ix.get(name, -1)))
        ref_t = ref_by_name.get(name, {})
        k = own[0] if len(own) else None
        targets.append(dict(
            name=name, geneId=ref_t.get('geneId', ''), chrom=ref_t.get('chrom', ''),
            start=ref_t.get('start', 0), end=ref_t.get('end', 0), guides=ref_t.get('guides', 0),
            knockdown=None if k is None else dict(log2fc=round(float(lfc[k]), 3), nlog10padj=round(float(lq[k]), 1),
                                                  significant=bool(sig[k])),
            tested=int(sel.sum()), up=int((sel & sig & (lfc > 0)).sum()), down=int((sel & sig & (lfc < 0)).sum()),
        ))

    out.mkdir(parents=True, exist_ok=True)

    def blocks(order, other, n_groups, name):
        # strongest first within each group, as in omics-studio hub/converters/crispr_to_viewer.py
        o = np.lexsort((-lp, order))
        recs = np.zeros(len(o), dtype=[('i', '<u4'), ('lfc', '<f4'), ('lp', '<f4'), ('lq', '<f4')])
        recs['i'], recs['lfc'], recs['lp'], recs['lq'] = other[o], lfc[o], lp[o], lq[o]
        counts = np.bincount(order, minlength=n_groups)
        offsets = np.concatenate([[0], np.cumsum(counts)[:-1]]) * 16
        recs.tofile(out / f'{name}.bin')
        np.column_stack([offsets, counts]).astype(np.float64).tofile(out / f'{name}.idx')

    blocks(t_ix, g_ix, len(names), 'de')
    blocks(g_ix, t_ix, len(genes), 'bygene')
    gene_ids = [ref_gene_id.get(g, '') for g in genes]
    (out / 'targets.json').write_text(json.dumps(
        dict(genes=genes, geneIds=gene_ids, targets=targets, threshold=f'FDR < {FDR}'), separators=(',', ':')))
    stats = dict(targets=len(names), genes=len(genes), tested=len(rows), significant=int(sig.sum()))
    (out / 'project.json').write_text(json.dumps(dict(
        title='Mixscale', kind='perturbseq', method='Mixscale (perturbation-score-weighted DE)', fdr=FDR, stats=stats),
        separators=(',', ':')))
    kd = [t['knockdown'] for t in targets if t['knockdown']]
    print(f'  {stats}; knockdown measured for {len(kd)} targets, '
          f'{sum(k["log2fc"] < 0 for k in kd)} negative, {sum(k["significant"] for k in kd)} at FDR < {FDR}')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*(Path(a) for a in sys.argv[1:]))
