// Lab-wide text shared with the main site (quertermouslab.github.io: src/data/lab.json).
import labJson from './lab.json';
import screensJson from './screens.json';

export const lab = labJson;

/** The main lab site; its pages are on the same domain, so its links are root-relative. */
export const mainSite = 'https://quertermouslab.stanford.edu';

export interface Source { accession: string; url: string }
export interface ScreenMeta {
  id: string; kind: 'enhancer' | 'perturbseq'; title: string; short: string; description: string;
  species: string; assembly: string; cell: string; method: string; citation?: string;
  sources: Source[]; stats: Record<string, number>;
  reports?: { title: string; file: string }[];
  /** alternative analyses of the same screen; the first is the default. `data` names the data folder (default: id). */
  analyses?: { id: string; label: string; data?: string; method: string; note: string }[];
  /** PerturbNMF program effects of each target (programs.json in the screen's data) and the program viewer page */
  programs?: { data: string; viewer: string; names: string; fdr: number };
}
export const screens = screensJson as ScreenMeta[];
