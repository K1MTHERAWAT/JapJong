#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = { env: '', envFile: '', file: '', confirm: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--env' && argv[i + 1]) {
      args.env = argv[i + 1].trim().toLowerCase();
      i += 1;
    } else if (argv[i] === '--env-file' && argv[i + 1]) {
      args.envFile = argv[i + 1].trim();
      i += 1;
    } else if (argv[i] === '--file' && argv[i + 1]) {
      args.file = argv[i + 1].trim();
      i += 1;
    } else if (argv[i] === '--confirm') {
      args.confirm = true;
    }
  }
  if (!args.env) {
    args.env = process.env.APP_ENV || (process.env.NODE_ENV === 'production' ? 'production' : 'dev');
  }
  return args;
}

function loadEnvFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!match) continue;
    let val = match[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[match[1]]) {
      process.env[match[1]] = val;
    }
  }
}

function hasCommand(cmd) {
  return spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;
}

function main() {
  const { env, envFile, file, confirm } = parseArgs(process.argv.slice(2));
  if (!file) {
    throw new Error('Please specify --file <path-to-backup.dump>');
  }
  if (env === 'production' && !confirm) {
    throw new Error('Restoring to production requires --confirm flag.');
  }

  const rootDir = process.cwd();
  const defaultEnvFile = env === 'staging' ? path.join(rootDir, '.env.staging') : path.join(rootDir, '.env');
  loadEnvFile(envFile ? path.resolve(envFile) : defaultEnvFile);

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(`DATABASE_URL is not set for environment "${env}"`);
  }

  const dumpPath = path.resolve(file);
  if (!fs.existsSync(dumpPath)) {
    throw new Error(`Backup file not found: ${dumpPath}`);
  }

  const shaPath = `${dumpPath}.sha256`;
  if (fs.existsSync(shaPath)) {
    const expected = fs.readFileSync(shaPath, 'utf-8').trim().split(/\s+/)[0];
    const actual = crypto.createHash('sha256').update(fs.readFileSync(dumpPath)).digest('hex');
    if (expected !== actual) {
      throw new Error(`SHA-256 checksum mismatch! Expected ${expected}, got ${actual}`);
    }
    console.log('[restore] SHA-256 checksum verified.');
  }

  const restoreFlags = ['--clean', '--if-exists', '--no-owner', '--no-acl', '--schema=public', `--dbname=${databaseUrl}`];
  let result;
  if (hasCommand('pg_restore')) {
    console.log(`[restore] Running local pg_restore into env=${env}...`);
    result = spawnSync('pg_restore', [...restoreFlags, dumpPath], { stdio: 'inherit' });
  } else if (hasCommand('docker')) {
    const dir = path.dirname(dumpPath);
    const base = path.basename(dumpPath);
    console.log(`[restore] pg_restore not found locally; running via docker (postgres:16-alpine) into env=${env}...`);
    result = spawnSync(
      'docker',
      ['run', '--rm', '-v', `${dir}:/backup`, 'postgres:16-alpine', 'pg_restore', ...restoreFlags, `/backup/${base}`],
      { stdio: 'inherit' },
    );
  } else {
    throw new Error('Neither "pg_restore" nor "docker" is available on this machine.');
  }

  if (result.status !== 0) {
    throw new Error(`pg_restore exited with code ${result.status}`);
  }
  console.log(`[restore] Database restored successfully to env=${env}.`);
}

try {
  main();
} catch (err) {
  console.error(`[restore] Error: ${err.message}`);
  process.exit(1);
}
