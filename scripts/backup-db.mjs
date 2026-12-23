#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = { env: '', envFile: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--env' && argv[i + 1]) {
      args.env = argv[i + 1].trim().toLowerCase();
      i += 1;
    } else if (argv[i] === '--env-file' && argv[i + 1]) {
      args.envFile = argv[i + 1].trim();
      i += 1;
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
  const check = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
  return check.status === 0;
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

async function sendFailureAlert(envName, message) {
  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;
  const text = `🚨 [JapJong DB Backup Failed] env=${envName}\nเวลา: ${new Date().toISOString()}\nสาเหตุ: ${message}`;
  const lower = webhookUrl.toLowerCase();
  const payload =
    lower.includes('discord.com/api/webhooks') || lower.includes('discordapp.com/api/webhooks')
      ? { content: text.slice(0, 1900) }
      : lower.includes('hooks.slack.com')
        ? { text }
        : { service: 'japjong-backup', env: envName, level: 'fatal', message, timestamp: new Date().toISOString() };

  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.warn(`Warning: Failed to send backup failure alert: ${err.message}`);
  }
}

function pruneOldBackups(dir, retentionDays) {
  if (!fs.existsSync(dir) || retentionDays <= 0) return 0;
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let deleted = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith('supabase-') || (!name.endsWith('.dump') && !name.endsWith('.sha256'))) {
      continue;
    }
    const fullPath = path.join(dir, name);
    const stat = fs.statSync(fullPath);
    if (stat.isFile() && stat.mtimeMs < cutoffMs) {
      fs.unlinkSync(fullPath);
      deleted += 1;
    }
  }
  return deleted;
}

async function main() {
  const { env, envFile } = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const defaultEnvFile = env === 'staging' ? path.join(rootDir, '.env.staging') : path.join(rootDir, '.env');
  loadEnvFile(envFile ? path.resolve(envFile) : defaultEnvFile);

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(`DATABASE_URL is not set for environment "${env}"`);
  }
  if (databaseUrl.includes(':6543')) {
    console.warn('Warning: Detected port 6543 (Transaction Pooler). Supabase pg_dump requires port 5432 (Direct/Session Pooler).');
  }

  const retentionDays = Math.max(1, Number(process.env.BACKUP_RETENTION_DAYS || 14));
  const backupDir = path.resolve(process.env.BACKUP_DIR || path.join(rootDir, 'backups', env));
  fs.mkdirSync(backupDir, { recursive: true });

  const fileName = `supabase-${formatTimestamp()}.dump`;
  const dumpPath = path.join(backupDir, fileName);
  const shaPath = `${dumpPath}.sha256`;

  const dumpArgs = ['--format=custom', '--no-owner', '--no-acl', '--schema=public', `--dbname=${databaseUrl}`, '--file', `/backup/${fileName}`];

  let result;
  if (hasCommand('pg_dump')) {
    console.log(`[backup] Running local pg_dump for env=${env}...`);
    result = spawnSync(
      'pg_dump',
      ['--format=custom', '--no-owner', '--no-acl', '--schema=public', `--dbname=${databaseUrl}`, '--file', dumpPath],
      { stdio: 'inherit' },
    );
  } else if (hasCommand('docker')) {
    console.log(`[backup] pg_dump not found locally; running via docker (postgres:16-alpine) for env=${env}...`);
    result = spawnSync(
      'docker',
      ['run', '--rm', '-v', `${backupDir}:/backup`, 'postgres:16-alpine', 'pg_dump', ...dumpArgs],
      { stdio: 'inherit' },
    );
  } else {
    throw new Error('Neither "pg_dump" nor "docker" is available on this machine.');
  }

  if (result.status !== 0) {
    if (fs.existsSync(dumpPath)) fs.unlinkSync(dumpPath);
    throw new Error(`pg_dump exited with code ${result.status}`);
  }

  const fileBuffer = fs.readFileSync(dumpPath);
  const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  fs.writeFileSync(shaPath, `${hash}  ${fileName}\n`, 'utf-8');

  const deletedCount = pruneOldBackups(backupDir, retentionDays);
  const sizeKb = (fileBuffer.length / 1024).toFixed(1);
  console.log(`[backup] Success: ${dumpPath} (${sizeKb} KB, sha256=${hash.slice(0, 12)}...)`);
  console.log(`[backup] Retention (${retentionDays} days): removed ${deletedCount} expired file(s).`);
}

main().catch(async (err) => {
  const { env } = parseArgs(process.argv.slice(2));
  console.error(`[backup] Error: ${err.message}`);
  await sendFailureAlert(env, err.message);
  process.exit(1);
});
