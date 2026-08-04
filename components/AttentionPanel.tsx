import { AlertTriangle, ArrowRight, CheckCircle2, LoaderCircle } from "lucide-react";
import type { AttentionItem } from "@/types/automation";

interface AttentionPanelProps {
  items: AttentionItem[];
  busyId?: string;
  onSelectSchedule: (scheduleId: string) => void;
  onAction: (
    item: AttentionItem,
    action: "retry" | "review" | "ignore" | "reconnect",
  ) => void;
}

const actionLabels = {
  retry: "다시 실행",
  reconnect: "다시 연결",
  review: "검토하기",
  ignore: "무시",
} as const;

export function AttentionPanel({
  items,
  busyId,
  onSelectSchedule,
  onAction,
}: AttentionPanelProps) {
  const activeItems = items.filter(
    (item) => item.status === "open" || item.status === "processing",
  );

  return (
    <section className="panel attention-panel" aria-labelledby="attention-title">
      <div className="attention-heading">
        <div>
          <h2 id="attention-title">확인이 필요한 작업</h2>
          <span>{activeItems.length}</span>
        </div>
        <p>오류 원인과 복구 행동을 실행 이력과 함께 관리합니다.</p>
      </div>
      {activeItems.length ? (
        <div className="attention-list">
          {activeItems.map((item) => (
            <article className={`attention-item attention-${item.status}`} key={item.id}>
              <button
                type="button"
                className="attention-select"
                onClick={() => item.automationId && onSelectSchedule(item.automationId)}
                disabled={!item.automationId}
                aria-label={`${item.title} 관련 자동화 선택`}
              >
                <span className="warning-icon" aria-hidden="true">
                  <AlertTriangle size={20} />
                </span>
                <span className="attention-copy">
                  <strong>{item.title}</strong>
                  <span>
                    {item.description}
                    {item.errorStage ? ` · ${item.errorStage} 단계` : ""}
                    {item.lastSuccessAt ? ` · 마지막 성공 ${new Date(item.lastSuccessAt).toLocaleString("ko-KR")}` : ""}
                  </span>
                </span>
              </button>
              <button
                className="attention-action"
                type="button"
                onClick={() => onAction(item, item.recoveryAction)}
                disabled={busyId === item.id || item.status === "processing"}
                data-testid={`attention-action-${item.recoveryAction}`}
                aria-live={item.status === "processing" ? "polite" : undefined}
              >
                {busyId === item.id || item.status === "processing"
                  ? <LoaderCircle className="spin" size={15} aria-hidden="true" />
                  : null}
                {item.status === "processing" ? "처리 중" : actionLabels[item.recoveryAction]}
              </button>
              <button
                className="attention-arrow"
                type="button"
                onClick={() => item.automationId && onSelectSchedule(item.automationId)}
                disabled={!item.automationId}
                aria-label={`${item.title} 상세 보기`}
              >
                <ArrowRight size={19} aria-hidden="true" />
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state attention-empty-state">
          <span className="attention-clear-icon" aria-hidden="true">
            <CheckCircle2 size={21} />
          </span>
          <p>확인이 필요한 작업이 없습니다.</p>
          <span>현재 처리할 실패나 검토 요청이 없습니다. 새 주의 항목이 생기면 여기에 표시합니다.</span>
        </div>
      )}
    </section>
  );
}
