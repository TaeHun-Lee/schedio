import { createHash } from "node:crypto";
import { access, cp, mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function sha256(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

async function verifyPackagedMigrations(source: string, packaged: string) {
  const relativeManifest = join("manifests", "epoch-0002.json");
  const sourceManifestPath = join(source, relativeManifest);
  const packagedManifestPath = join(packaged, relativeManifest);
  if (await sha256(sourceManifestPath) !== await sha256(packagedManifestPath)) {
    throw new Error("Packaged migration manifest differs from its source.");
  }
  const manifest = JSON.parse(await readFile(sourceManifestPath, "utf8")) as {
    branches: Record<string, Array<{ name: string; bytesSha256: string }>>;
    migrationRoots: Record<string, string>;
    previousEpoch: { manifestBytesSha256: string };
  };
  const previousRelativeManifest = join("manifests", "epoch-0001.json");
  for (const root of [source, packaged]) {
    if (await sha256(join(root, previousRelativeManifest)) !== manifest.previousEpoch.manifestBytesSha256) {
      throw new Error("Packaged predecessor manifest hash mismatch.");
    }
  }
  for (const [branch, entries] of Object.entries(manifest.branches)) {
    if (!["bootstrap", "adoptLegacy", "forward"].includes(branch)) {
      throw new Error(`Unknown packaged migration branch: ${branch}`);
    }
    for (const entry of entries) {
      const rootPrefix = manifest.migrationRoots[entry.name]?.replace(/^migrations\//, "");
      if (!rootPrefix || !/^epoch-[0-9]{4}\/(bootstrap|adopt-legacy|forward)$/.test(rootPrefix)) {
        throw new Error(`Unknown packaged migration root: ${entry.name}`);
      }
      const relative = join(rootPrefix, entry.name);
      const [sourceHash, packagedHash] = await Promise.all([
        sha256(join(source, relative)),
        sha256(join(packaged, relative)),
      ]);
      if (sourceHash !== entry.bytesSha256 || packagedHash !== entry.bytesSha256) {
        throw new Error(`Packaged migration hash mismatch: ${entry.name}`);
      }
    }
  }
}

// Packages Sites metadata and migrations after Vite finishes compiling.
export function sites(): Plugin {
  let root = process.cwd();

  return {
    name: "sites",
    apply: "build",
    configResolved(config) {
      root = config.root;
    },
    async closeBundle() {
      const outputDirectory = resolve(root, "dist", ".openai");
      const hostingConfig = resolve(root, ".openai", "hosting.json");
      const migrationSource = resolve(root, "migrations");
      const migrationOutput = resolve(outputDirectory, "migrations");

      await rm(outputDirectory, { recursive: true, force: true });
      await mkdir(outputDirectory, { recursive: true });

      if (await exists(hostingConfig)) {
        await cp(hostingConfig, resolve(outputDirectory, "hosting.json"));
      }
      if (await exists(migrationSource)) {
        await cp(migrationSource, migrationOutput, {
          recursive: true,
        });
        await verifyPackagedMigrations(migrationSource, migrationOutput);
      }
    },
  };
}
