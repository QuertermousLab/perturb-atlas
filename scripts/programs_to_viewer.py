#!/usr/bin/env python3
"""Write programs.json: which PerturbNMF gene programs each target changes, for the Perturb viewer.

Input: the MAST perturbation-on-program table used to build the PerturbNMF program viewer, with the columns
    program_name  target_name  log2FC  adj_pval
(on THOR: .../cNMF/Helen_allgene/PerturbNMF_Step3C_SerumFed_K50/inputs/MAST_B2.txt; log2FC is the MAST coefficient
of the program's usage on the perturbation, adj_pval its FDR across perturbations).

Only target–program pairs at FDR < 0.05 are kept, the threshold the program viewer uses for "significant regulators".
Program names and categories are not stored here; the site reads them from src/data/program-names/*.json, so they can
be edited without a new data release.

    python3 scripts/programs_to_viewer.py MAST_B2.txt public/data/hcasmc-genome-scale-perturbseq/programs.json
"""
import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

FDR = 0.05


def main(src: Path, out: Path):
    by_target = defaultdict(list)
    programs, n = set(), 0
    with src.open() as f:
        for r in csv.DictReader(f, delimiter='\t'):
            n += 1
            prog = int(r['program_name'])
            programs.add(prog)
            q = float(r['adj_pval'])
            if q < FDR:
                nlog = 300.0 if q <= 0 else min(-math.log10(q), 300.0)
                by_target[r['target_name']].append([prog, round(float(r['log2FC']), 3), round(nlog, 1)])
    for rows in by_target.values():
        rows.sort(key=lambda x: (-x[2], -abs(x[1])))
    out.write_text(json.dumps(dict(fdr=FDR, programs=len(programs), method='MAST on PerturbNMF program usage (K = 50)',
                                   columns=['program', 'log2fc', 'nlog10padj'], targets=dict(sorted(by_target.items()))),
                              separators=(',', ':')))
    pairs = sum(len(v) for v in by_target.values())
    print(f'  {n:,} target-program tests, {len(programs)} programs; {pairs:,} pairs at FDR < {FDR} '
          f'in {len(by_target)} targets -> {out} ({out.stat().st_size / 1024:.0f} KB)')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
