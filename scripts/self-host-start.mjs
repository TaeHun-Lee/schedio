import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.SCHEDIO_SQLITE_PATH ||= path.join(root, ".schedio-selfhost", "schedio.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR ||= path.join(root, ".schedio-selfhost", "artifacts");

register("./node-cloudflare-loader.mjs", import.meta.url);

const cli = path.join(root, "node_modules", "vinext", "dist", "cli.js");
process.argv = [process.execPath, cli, "start", ...process.argv.slice(2)];
await import(pathToFileURL(cli).href);
