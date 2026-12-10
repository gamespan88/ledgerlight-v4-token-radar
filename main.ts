// Ledgerlight — token launch radar (Node 22, standard library only).
// Reads the sealed DefiLlama snapshot, ranks the protocols that record no
// token by implied launch value (dashboard/model.js), writes board.json,
// data.js, the dashboard and screenshots, and dossier.json via the vendored
// make.fun library. Deterministic, offline, no wallet, no transactions.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, parseSnapshot } from './lib/radar.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`ledgerlight: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const radar = buildRadar(snapshot);
const issue = boardIssue(radar.boardRows, snapshot);
if (issue !== null) {
  process.stderr.write(`ledgerlight: board refused locally: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: radar.boardRows })}\n`, { mode: 0o644 });
writeFileSync(join(out, 'data.js'), radar.dataScript, { mode: 0o644 });

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  chmodSync(to, 0o755);
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    chmodSync(join(to, name), 0o644);
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`ledgerlight: screenshots/ holds ${shots.length}, need 3\n`);
  process.exit(1);
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
  { mode: 0o644 },
);

process.stdout.write(
  `ledgerlight: ${radar.boardRows.length} rows, watchlist ${radar.data.audit.watchlist}/${snapshot.watchlist.length}, ` +
  `odds AUC ${radar.data.oddsHead.auc.toFixed(3)} Brier ${radar.data.oddsHead.brier.toFixed(3)}, ` +
  `value miss x${radar.data.valueHead.miss.toFixed(2)}\n`,
);
