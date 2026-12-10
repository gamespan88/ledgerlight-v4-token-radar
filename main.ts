// Ledgerlight entry point (Node 22, standard library only).
// It reads the sealed DefiLlama snapshot, ranks every protocol that
// records no token by implied launch value using the dashboard model,
// and writes the board, the dashboard payload, the dashboard itself,
// the screenshots and the dossier through the vendored make.fun
// library. The run is deterministic and offline: no wallet, no
// transactions, no network. Run it from the repository root with
// MAKEFUN_OUTPUT_DIR set and --input pointing at the snapshot file.
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync,
  readdirSync, statSync, writeFileSync,
} from 'node:fs';
import { join as joinPath } from 'node:path';
import { fileURLToPath as pathFromFileUrl } from 'node:url';
import { assembleRadar, findBoardProblem, readSnapshotText } from './lib/radar.ts';
import { buildDossier as makeDossier } from './vendor/makefun-board.ts';

const repoRoot = pathFromFileUrl(new URL('.', import.meta.url));

function readArgument(argumentName: string, fallbackValue: string): string {
  const flagPosition = process.argv.indexOf(`--${argumentName}`);
  if (flagPosition >= 0 && flagPosition + 1 < process.argv.length) {
    return process.argv[flagPosition + 1]!; }
  const equalsForm = process.argv.find(
    (candidate) => candidate.startsWith(`--${argumentName}=`));
  return equalsForm === undefined
    ? fallbackValue : equalsForm.slice(argumentName.length + 3); }

const inputArgument = readArgument(
  'input', process.env.MAKEFUN_INPUT_DIR ?? '/input');
const snapshotPath = inputArgument.endsWith('.json')
  ? inputArgument : joinPath(inputArgument, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`ledgerlight: no snapshot at ${snapshotPath}\n`);
  process.exit(2); }
const outputDir = readArgument(
  'output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = readSnapshotText(readFileSync(snapshotPath, 'utf8'));
const radarResult = assembleRadar(snapshot);
const boardProblem = findBoardProblem(radarResult.boardRows, snapshot);
if (boardProblem !== null) {
  process.stderr.write(`ledgerlight: board refused locally: ${boardProblem}\n`);
  process.exit(1); }

mkdirSync(outputDir, { recursive: true });
writeFileSync(joinPath(outputDir, 'board.json'),
  `${JSON.stringify({ rows: radarResult.boardRows })}\n`, { mode: 0o644 });
writeFileSync(joinPath(outputDir, 'data.js'), radarResult.dataScript,
  { mode: 0o644 });

function copyDirectoryFiles(sourceDir: string, targetDir: string): string[] {
  if (!existsSync(sourceDir)) return [];
  mkdirSync(targetDir, { recursive: true });
  chmodSync(targetDir, 0o755);
  const copiedNames: string[] = [];
  for (const entryName of readdirSync(sourceDir).sort()) {
    if (entryName.startsWith('.')) continue;
    const sourcePath = joinPath(sourceDir, entryName);
    if (!statSync(sourcePath).isFile()) continue;
    copyFileSync(sourcePath, joinPath(targetDir, entryName));
    chmodSync(joinPath(targetDir, entryName), 0o644);
    copiedNames.push(entryName); }
  return copiedNames; }

copyDirectoryFiles(joinPath(repoRoot, 'dashboard'),
  joinPath(outputDir, 'dashboard'));
const screenshotNames = copyDirectoryFiles(
  joinPath(repoRoot, 'screenshots'), joinPath(outputDir, 'screenshots'));
if (screenshotNames.length < 3) {
  process.stderr.write(
    `ledgerlight: screenshots/ holds ${screenshotNames.length}, need 3\n`);
  process.exit(1); }

const dossierText = makeDossier(outputDir, {
  text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 } });
writeFileSync(joinPath(outputDir, 'dossier.json'), dossierText,
  { mode: 0o644 });

process.stdout.write(`ledgerlight: ${radarResult.boardRows.length} rows, ` +
  `watchlist ` +
  `${radarResult.data.audit.watchlist}/${snapshot.watchlist.length}, ` +
  `odds AUC ${radarResult.data.oddsHead.auc.toFixed(3)} ` +
  `Brier ${radarResult.data.oddsHead.brier.toFixed(3)}, ` +
  `value miss x${radarResult.data.valueHead.miss.toFixed(2)}\n`);
