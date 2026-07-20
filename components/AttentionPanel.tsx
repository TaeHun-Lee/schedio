import { AlertTriangle, ArrowRight, LoaderCircle } from "lucide-react";
import type { AttentionItemData } from "@/types/schedule";

interface AttentionPanelProps {
  items: AttentionItemData[];
  onSelectSchedule: (scheduleId: string) => void;
  onAction: (item: AttentionItemData) => void;
}

function AttentionItem({
  item,
  onSelectSchedule,
  onAction,
}: {
  item: AttentionItemData;
  onSelectSchedule: (scheduleId: string) => void;
  onAction: (item: AttentionItemData) => void;
}) {
  const buttonLabel = item.status === "running"
    ? "실행 중"
    : item.status === "resolved"
      ? "완료"
      : item.actionLabel;

  return (
    <article className={`attention-item attention-${item.status}`}>
      <button
        type="button"
        className="attention-select"
        onClick={() => item.scheduleId && onSelectSchedule(item.scheduleId)}
        disabled={!item.scheduleId}
        aria-label={item.scheduleId ? `${item.title} 관련 일정 선택` : item.title}
      >
        <span className="warning-icon" aria-hidden="true">
          <AlertTriangle size={20} />
        </span>
        <span className="attention-copy">
          <strong>{item.title}</strong>
          <span>{item.description}</span>
        </span>
      </button>
      <button
        className="attention-action"
        type="button"
        onClick={() => onAction(item)}
        disabled={item.status !== "idle"}
        data-testid={`attention-action-${item.action}`}
      >
        {item.status === "running" ? <LoaderCircle className="spin" size={15} aria-hidden="true" /> : null}
        {buttonLabel}
      </button>
      <button
        className="attention-arrow"
        type="button"
        onClick={() => item.scheduleId && onSelectSchedule(item.scheduleId)}
        disabled={!item.scheduleId}
        aria-label={`${item.title} 상세 보기`}
      >
        <ArrowRight size={19} aria-hidden="true" />
      </button>
    </article>
  );
}

export function AttentionPanel({ items, onSelectSchedule, onAction }: AttentionPanelProps) {
  return (
    <section className="panel attention-panel" aria-labelledby="attention-title">
      <div className="attention-heading">
        <div>
          <h2 id="attention-title">확인이 필요한 작업</h2>
          <span>{items.filter((item) => item.status === "idle").length}</span>
        </div>
        <p>문제가 발생했거나 사용자의 확인을 기다리는 작업입니다.</p>
      </div>
      <div className="attention-list">
        {items.map((item) => (
          <AttentionItem
            key={item.id}
            item={item}
            onSelectSchedule={onSelectSchedule}
            onAction={onAction}
          />
        ))}
      </div>
    </section>
  );
}
