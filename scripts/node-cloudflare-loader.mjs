import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const runtimeUrl = new URL("./node-cloudflare-runtime.mjs", import.meta.url).href;
const repositoryUrl = new URL("../", import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "cloudflare:workers") {
    return { url: runtimeUrl, shortCircuit: true };
  }
  if (specifier.startsWith("@/")) {
    const relative = specifier.slice(2);
    const candidates = [
      new URL(`${relative}.ts`, repositoryUrl),
      new URL(`${relative}.tsx`, repositoryUrl),
      new URL(`${relative}/index.ts`, repositoryUrl),
    ];
    const candidate = candidates.find((url) => existsSync(fileURLToPath(url)));
    if (candidate) return { url: candidate.href, shortCircuit: true };
  }
  if (specifier.startsWith(".") && context.parentURL && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    const base = new URL(specifier, context.parentURL);
    const candidates = [
      new URL(`${base.href}.ts`),
      new URL(`${base.href}.tsx`),
      new URL(`${base.href}/index.ts`),
    ];
    const candidate = candidates.find((url) => existsSync(fileURLToPath(url)));
    if (candidate) return { url: candidate.href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
