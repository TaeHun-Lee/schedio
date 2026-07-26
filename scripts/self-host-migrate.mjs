import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeD1Database } from "./node-cloudflare-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = path.join(root, "drizzle");
const databasePath = path.resolve(
  process.env.SCHEDIO_SQLITE_PATH || path.join(root, ".schedio-selfhost", "schedio.sqlite3"),
);
const d1 = new NodeD1Database(databasePath);
const database = d1.database;

database.exec(`
  CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

const applied = new Set(
  database.prepare("SELECT name FROM d1_migrations").all().map((row) => row.name),
);
const files = fs.readdirSync(migrationDirectory)
  .filter((name) => /^\d+_.+\.sql$/.test(name))
  .sort();

for (const name of files) {
  if (applied.has(name)) continue;
  const sql = fs.readFileSync(path.join(migrationDirectory, name), "utf8");
  database.exec(sql);
  database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
  console.log(`Applied ${name}`);
}

console.log(`Self-hosted database is current: ${databasePath}`);
