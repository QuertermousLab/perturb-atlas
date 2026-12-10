#!/usr/bin/env bash
# Run on THOR: pack each public screen's viewer files (Omics Canvas format) into <out>/<screen>.tar for the data
# release. The screen ids must match src/data/screens.json.
#   scripts/export-screens.sh /tmp/perturb-atlas-data
set -euo pipefail
out=${1:?usage: export-screens.sh <output folder>}
view=/nfs/baldar/quanyiz/app/athena/crispr/data/view
scripts=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

pack() {  # pack <screen id> <folder> [extra file …]
  id=$1 dir=$2; shift 2
  stage=$(mktemp -d)
  for f in project.json tests.json targets.json de.idx de.bin bygene.idx bygene.bin programs.json; do
    [ -f "$dir/$f" ] && cp "$dir/$f" "$stage/"
  done
  for f in "$@"; do cp "$f" "$stage/"; done
  tar -cf "$out/$id.tar" -C "$stage" .
  rm -rf "$stage"
  echo "$id: $(du -h "$out/$id.tar" | cut -f1)"
}

# 971-gene screen: SCEPTRE results (IGVF), the PerturbNMF program explorer and each target's program effects
nmf=/nfs/baldar/quanyiz/SplitPool/Large/cNMF/Helen_allgene/PerturbNMF_Step3C_SerumFed_K50
python3 "$scripts/programs_to_viewer.py" "$nmf/inputs/MAST_B2.txt" "$work/programs.json"
pack hcasmc-genome-scale-perturbseq "$view/hcasmc-genome-scale-perturbseq" "$nmf/Report/program_viewer.html" "$work/programs.json"
# ... and its Mixscale re-analysis, shown with the analysis switch on the same page
python3 "$scripts/mixscale_to_viewer.py" /nfs/baldar/quanyiz/SplitPool/Large/Markers/gene \
  "$view/hcasmc-genome-scale-perturbseq" "$work/mixscale"
pack hcasmc-genome-scale-perturbseq-mixscale "$work/mixscale"
pack hcasmc-tss-perturbseq "$view/hcasmc-tss-perturbseq"
pack mouse-invivo-perturbseq "$view/mouse-invivo-perturbseq"
pack hcasmc-enhancer-tapseq "$view/hcasmc-enhancer-tapseq"
