const secretPatterns = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~-]{12,}\b/gi,
  /\b[A-Fa-f0-9]{32,}\b/g,
];

export function redactSensitiveText(value: string) {
  return secretPatterns.reduce(
    (current, pattern) => current.replace(pattern, "[REDACTED]"),
    value,
  );
}

export function safeErrorMessage(code: string) {
  const messages: Record<string, string> = {
    MODEL_CREDENTIALS_MISSING: "모델 연결 설정이 필요합니다.",
    MODEL_TIMEOUT: "모델 응답 제한 시간을 초과했습니다.",
    MODEL_RATE_LIMITED: "모델 요청이 일시적으로 제한되었습니다.",
    MODEL_TOKEN_LIMIT: "실행 입력이 모델 허용 길이를 초과했습니다.",
    MODEL_REFUSED: "모델이 요청 처리를 거절했습니다.",
    EMPTY_MODEL_OUTPUT: "모델이 결과를 반환하지 않았습니다.",
    MODEL_CALL_FAILED: "모델 호출 중 오류가 발생했습니다.",
    MODEL_COST_POLICY_UNVERIFIED: "실행에 고정된 모델 비용 정책을 검증할 수 없습니다.",
    MODEL_PRICING_UNKNOWN: "실행에 고정된 모델 가격을 확인할 수 없습니다.",
    MODEL_COST_LIMIT_EXCEEDED: "모델 요청의 최대 예상 비용이 실행 한도를 초과했습니다.",
    INPUT_COLLECTION_FAILED: "실행 입력을 준비하지 못했습니다.",
    RESULT_VALIDATION_FAILED: "결과 형식 검증이 필요합니다.",
    WORKER_LEASE_EXPIRED: "실행 작업이 제한 시간 안에 완료되지 않았습니다.",
  };
  return messages[code] ?? "실행 중 오류가 발생했습니다.";
}

export function rawOutputStorageKey(
  workspaceId: string,
  automationId: string,
  runId: string,
) {
  const safe = (value: string) => value.replace(/[^A-Za-z0-9._-]/g, "_");
  return [
    "workspaces",
    safe(workspaceId),
    "automations",
    safe(automationId),
    "runs",
    safe(runId),
    "raw-output.txt",
  ].join("/");
}
