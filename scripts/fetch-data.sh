#!/usr/bin/env bash
# Put the screens' data files in public/data/<screen>/ from the repository's data release (one .tar per screen).
#   DATA_TAG=data-v1 npm run data
# The build (and GitHub Pages) serves them at /perturb-atlas/data/<screen>/…; the viewer reads them by range request.
set -euo pipefail
cd "$(dirname "$0")/.."
tag=${DATA_TAG:-$(cat DATA_VERSION)}
repo=${GITHUB_REPOSITORY:-QuertermousLab/perturb-atlas}
mkdir -p .data-cache public/data
gh release download "$tag" --repo "$repo" --pattern '*.tar' --dir .data-cache --clobber
for t in .data-cache/*.tar; do
  id=$(basename "$t" .tar)
  rm -rf "public/data/$id" && mkdir -p "public/data/$id"
  tar -xf "$t" -C "public/data/$id"
  echo "$id: $(ls "public/data/$id" | tr '\n' ' ')"
done
