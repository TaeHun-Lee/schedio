export function schedulerInternalSecretMatches(
  configuredSecret: string | undefined,
  receivedSecret: string | undefined,
) {
  const expected = configuredSecret ?? "";
  const received = receivedSecret ?? "";
  if (expected.trim().length === 0 || received.trim().length === 0) return false;

  const length = Math.max(expected.length, received.length);
  let mismatch = expected.length ^ received.length;
  for (let index = 0; index < length; index += 1) {
    mismatch |= (expected.charCodeAt(index) || 0) ^ (received.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}
