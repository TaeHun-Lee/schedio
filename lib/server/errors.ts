import type { ApiErrorPayload } from "@/types/automation";

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(
    code: string,
    message: string,
    status: number,
    retryable = false,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.details = details;
  }
}

export function requestIdFrom(request: Request) {
  return request.headers.get("x-request-id")?.slice(0, 128)
    || crypto.randomUUID();
}

export function errorResponse(error: unknown, requestId: string) {
  const appError = error instanceof AppError
    ? error
    : new AppError(
        "INTERNAL_ERROR",
        "요청을 처리하지 못했습니다.",
        500,
        true,
      );
  const payload: ApiErrorPayload = {
    error: {
      code: appError.code,
      message: appError.message,
      retryable: appError.retryable,
      requestId,
      details: appError.status < 500 ? appError.details : undefined,
    },
  };
  const response = Response.json(payload, {
    status: appError.status,
    headers: { "x-request-id": requestId },
  });
  applyResponseSecurityHeaders(response);
  return response;
}

function applyResponseSecurityHeaders(response: Response, request?: Request) {
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("x-frame-options", "DENY");
  response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  response.headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if (!request || request.method === "GET" || request.method === "HEAD") {
    response.headers.set("cache-control", "private, no-store, max-age=0");
  }
}

function assertSameOriginMutation(request: Request) {
  if ((["GET", "HEAD", "OPTIONS"] as string[]).includes(request.method)) return;
  const origin = request.headers.get("origin");
  if (!origin) return;
  const expected = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const expectedProto = forwardedProto === "http" || forwardedProto === "https"
    ? forwardedProto
    : expected.protocol.slice(0, -1);
  const expectedOrigin = forwardedHost
    ? `${expectedProto}://${forwardedHost}`
    : expected.origin;
  if (origin !== expectedOrigin) {
    throw new AppError("ORIGIN_MISMATCH", "허용되지 않은 출처의 변경 요청입니다.", 403);
  }
}

export async function routeHandler(
  request: Request,
  handler: (requestId: string) => Promise<Response>,
) {
  const requestId = requestIdFrom(request);
  try {
    assertSameOriginMutation(request);
    const response = await handler(requestId);
    response.headers.set("x-request-id", requestId);
    applyResponseSecurityHeaders(response, request);
    return response;
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error(JSON.stringify({
        level: "error",
        event: "api_request_failed",
        requestId,
        code: "INTERNAL_ERROR",
        errorName: error instanceof Error ? error.name : "UnknownError",
        errorMessage: error instanceof Error
          ? error.message.slice(0, 512)
          : "Non-error value thrown",
      }));
    }
    return errorResponse(error, requestId);
  }
}
