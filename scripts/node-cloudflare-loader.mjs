const runtimeUrl = new URL("./node-cloudflare-runtime.mjs", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "cloudflare:workers") {
    return { url: runtimeUrl, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
