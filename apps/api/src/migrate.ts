import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import './env.js';

const folder = new URL('../db/migrations/', import.meta.url);

/** Applies every file in db/migrations in order. Each one is safe to run again. */
export async function migrate(connectionString: string): Promise<string[]> {
  const pool = new Pool({ connectionString, max: 1 });
  try {
    const files = (await readdir(folder)).filter(file => file.endsWith('.sql')).sort();
    for (const file of files) await pool.query(await readFile(new URL(file, folder), 'utf8'));
    return files;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Set DATABASE_URL first.');
    process.exitCode = 1;
  } else {
    console.info(`Applied: ${(await migrate(url)).join(', ')}`);
  }
}
