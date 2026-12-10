# Perturb Atlas

Public, interactive results of the [Quertermous Lab](https://quertermouslab.stanford.edu)'s CRISPRi screens in coronary
artery smooth muscle cells: **https://quertermouslab.stanford.edu/perturb-atlas/**

| Screen | IGVF |
| --- | --- |
| HCASMC TSS CRISPRi · Perturb-seq (971 genes) | [IGVFDS6248NDUW](https://data.igvf.org/analysis-sets/IGVFDS6248NDUW/) |
| HCASMC TSS CRISPRi · Perturb-seq (56 genes) | [IGVFDS6546QFJY](https://data.igvf.org/analysis-sets/IGVFDS6546QFJY/) |
| Mouse in vivo CRISPRi · Perturb-seq (19 genes) | [IGVFDS8039PPZU](https://data.igvf.org/analysis-sets/IGVFDS8039PPZU/) |
| HCASMC enhancer CRISPRi · TAP-seq | [IGVFDS8572NQGC](https://data.igvf.org/analysis-sets/IGVFDS8572NQGC/), [IGVFDS5581QHNK](https://data.igvf.org/analysis-sets/IGVFDS5581QHNK/) |

The site is static: an [Astro](https://astro.build) build in the lab website's design (layout, navigation, fonts and
colors copied from [quertermouslab.github.io](https://github.com/QuertermousLab/quertermouslab.github.io)), with the
Perturb viewer of [Omics Studio](https://github.com/QuertermousLab/omics-studio) (`hub/web/src/crispr-page.ts`) adapted
to read its data as plain files. Perturb-seq results are read by HTTP range request, so a page loads only the target or
gene being viewed.

## Layout

```
src/data/screens.json   the public screens: titles, descriptions, IGVF accessions, numbers on the home page,
                        alternative analyses of a screen (`analyses`) and its PerturbNMF programs (`programs`)
src/data/program-names/ short names and categories of the gene programs (edit here; no data release needed)
src/pages/              home page (index.astro) and one viewer page per screen ([screen].astro)
src/viewer/             viewer script, data reader, canvas plots and styles
scripts/                export-screens.sh (run on THOR), fetch-data.sh (used by the build), and the converters
                        mixscale_to_viewer.py and programs_to_viewer.py that export-screens.sh calls
DATA_VERSION            the data release the build uses
```

## Data

The screens' files are not in git. Each screen is one `.tar` asset of a GitHub release (`data-v1`, …) holding the files
written by the Omics Canvas converters (`project.json`, `targets.json`, `de.bin` / `de.idx`, `bygene.bin` / `bygene.idx`,
or `tests.json` for enhancer screens) and any report pages. The build downloads them into `public/data/<screen>/`.

### Analyses and gene programs

A screen can be shown under more than one analysis. The 971-gene HCASMC screen has the SCEPTRE results released on IGVF
(default) and the lab's Mixscale re-analysis (`?a=mixscale`), switched in the page header. Each analysis has its own data
folder; the Mixscale one (`hcasmc-genome-scale-perturbseq-mixscale`) is written by `scripts/mixscale_to_viewer.py` from
the per-target Mixscale tables, whose log2FC column is control vs perturbed and is negated so that knockdown is negative.

The same screen's `programs.json` (written by `scripts/programs_to_viewer.py` from the PerturbNMF MAST table) lists the
gene programs each target changes at FDR < 0.05. The viewer shows them under the selected target, named from
`src/data/program-names/`, each linking to its page in the PerturbNMF program explorer (`program_viewer.html#program-N`).

### Updating data

To update or add a screen:

1. Convert it in Omics Canvas on THOR (or with `hub/converters/crispr_to_viewer.py`).
2. Add it to `scripts/export-screens.sh` and `src/data/screens.json`, then run on THOR:
   `scripts/export-screens.sh /tmp/perturb-atlas-data`
3. Publish the tars as a new release and point `DATA_VERSION` at it:
   ```bash
   gh release create data-v2 /tmp/perturb-atlas-data/*.tar --repo QuertermousLab/perturb-atlas --title "Screen data v2" --notes "…"
   echo data-v2 > DATA_VERSION
   ```
4. Open a pull request; merging it to `main` deploys the site.

Only publish screens whose data are public (released on the IGVF Data Portal or published).

## Develop

```bash
npm ci
npm run data      # downloads the screens of DATA_VERSION (needs gh signed in)
npm run dev       # http://localhost:4322/perturb-atlas/
```

Links to the main site's pages (`/research/`, `/resources/`, …) are root-relative and work on the deployed domain only.
