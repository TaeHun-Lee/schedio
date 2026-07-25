import type { ApiErrorPayload } from "@/types/automation";

export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly retryable = false,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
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
  return Response.json(payload, {
    status: appError.status,
    headers: { "x-request-id": requestId },
  });
}

export async function routeHandler(
  request: Request,
  handler: (requestId: string) => Promise<Response>,
) {
  const requestId = requestIdFrom(request);
  try {
    const response = await handler(requestId);
    response.headers.set("x-request-id", requestId);
    return response;
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error(JSON.stringify({
        level: "error",
        event: "api_request_failed",
        requestId,
        code: "INTERNAL_ERROR",
      }));
    }
    return errorResponse(error, requestId);
  }
}
