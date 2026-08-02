import { AppError } from "@/lib/server/errors";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import { schedulerInternalSecretMatches } from "@/lib/schedulerInternalAuth";

export interface RequestActor {
  ownerId: string;
  workspaceId: string;
  displayName: string;
}

const EMAIL_HEADER = "oai-authenticated-user-email";
const NAME_HEADER = "oai-authenticated-user-full-name";
const NAME_ENCODING_HEADER = "oai-authenticated-user-full-name-encoding";
const WORKSPACE_HEADER = "oai-authenticated-workspace-id";
const TAILSCALE_LOGIN_HEADER = "tailscale-user-login";
const TAILSCALE_NAME_HEADER = "tailscale-user-name";

function isLocalRequest(request: Request) {
  const hostname = new URL(request.url).hostname;
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function actorFromRequest(request: Request): RequestActor {
  const trustTailscaleHeaders = getRuntimeEnv().SCHEDIO_TRUST_TAILSCALE_HEADERS === "enabled";
  const tailscaleLogin = trustTailscaleHeaders
    ? request.headers.get(TAILSCALE_LOGIN_HEADER)?.trim().toLowerCase()
    : undefined;
  const email = request.headers.get(EMAIL_HEADER)?.trim().toLowerCase() || tailscaleLogin;
  if (!email) {
    if (isLocalRequest(request)) {
      return {
        ownerId: "local@schedio.dev",
        workspaceId: "personal:local@schedio.dev",
        displayName: "Local Developer",
      };
    }
    throw new AppError(
      "UNAUTHENTICATED",
      "로그인이 필요합니다.",
      401,
      false,
    );
  }

  const encodedName = request.headers.get(NAME_HEADER);
  let displayName = trustTailscaleHeaders
    ? request.headers.get(TAILSCALE_NAME_HEADER)?.trim() || email
    : email;
  if (
    encodedName
    && request.headers.get(NAME_ENCODING_HEADER) === "percent-encoded-utf-8"
  ) {
    try {
      displayName = decodeURIComponent(encodedName);
    } catch {
      displayName = email;
    }
  }

  const workspaceHeader = request.headers.get(WORKSPACE_HEADER)?.trim();
  return {
    ownerId: email,
    workspaceId: workspaceHeader || `personal:${email}`,
    displayName,
  };
}

export function requireInternalRequest(request: Request) {
  const expected = getRuntimeEnv().SCHEDIO_INTERNAL_SECRET?.trim();
  if (!expected && isLocalRequest(request)) return;
  const received = request.headers.get("x-schedio-internal-key")?.trim();
  if (!expected || !received || received !== expected) {
    throw new AppError("FORBIDDEN", "허용되지 않은 내부 요청입니다.", 403);
  }
}

/** Scheduler control-plane endpoints never inherit the localhost auth bypass. */
export function requireSchedulerInternalRequest(request: Request) {
  const expected = getRuntimeEnv().SCHEDIO_INTERNAL_SECRET;
  const received = request.headers.get("x-schedio-internal-key") ?? undefined;
  if (!schedulerInternalSecretMatches(expected, received)) {
    throw new AppError("FORBIDDEN", "Scheduler internal authentication failed.", 403);
  }
}
