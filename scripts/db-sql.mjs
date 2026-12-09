#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

function readEnv() {
  const file = join(root, '.env');
  const env = { POSTGRES_USER: 'stockroom', POSTGRES_DB: 'stockroom' };
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

const env = readEnv();
const files = process.argv.slice(2).map((f) => resolve(root, f));

if (!files.length) {
  console.error('Usage : node scripts/db-sql.mjs <fichier.sql> [autre.sql ...]');
  process.exit(1);
}

for (const file of files) {
  if (!existsSync(file)) {
    console.error(`Fichier introuvable : ${file}`);
    process.exit(1);
  }
}

for (const file of files) {
  process.stdout.write(`\n--- ${file.slice(root.length + 1)} ---\n`);
  const result = spawnSync(
    'docker',
    [
      'compose', 'exec', '-T', 'postgres',
      'psql', '-v', 'ON_ERROR_STOP=1',
      '-U', env.POSTGRES_USER,
      '-d', env.POSTGRES_DB,
      '-f', '-',
    ],
    { cwd: root, input: readFileSync(file), stdio: ['pipe', 'inherit', 'inherit'] },
  );

  if (result.error) {
    console.error(`Echec du lancement de docker : ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`\nEchec sur ${file} (code ${result.status}).`);
    process.exit(result.status ?? 1);
  }
}

process.stdout.write('\nTermine.\n');
