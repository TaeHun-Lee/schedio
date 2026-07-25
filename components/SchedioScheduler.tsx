"use client";

import { useState, useMemo } from "react";
import { Clock, Play, CheckCircle2, AlertCircle } from "lucide-react";
import type { ExecutionRun } from "@/types/automation";

interface SchedioSchedulerProps {
  automationId: string;
  name: string;
  scheduleLabel: string;
  nextRunAt?: string;
  runs: ExecutionRun[];
  onManualRun: (automationId: string) => void;
  onRetryRun: (runId: string) => void;
  isCurrentlyRunning: boolean;
}

export function SchedioScheduler({
  automationId,
  name,
  scheduleLabel,
  nextRunAt,
  runs,
  onManualRun,
  onRetryRun,
  isCurrentlyRunning,
}: SchedioSchedulerProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const formattedNextRun = useMemo(() => {
    if (!nextRunAt) return "예정 없음";
    const date = new Date(nextRunAt);
    return date.toLocaleString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [nextRunAt]);

  const latestRun = useMemo(() => {
    const automationRuns = runs.filter((r) => r.automationId === automationId);
    if (automationRuns.length === 0) return null;
    return automationRuns.sort((a, b) =>
      new Date(b.startedAt || 0).getTime() - new Date(a.startedAt || 0).getTime()
    )[0];
  }, [runs, automationId]);

  const pendingCount = useMemo(() => {
    return runs.filter(
      (r) =>
        r.automationId === automationId &&
        r.trigger === "scheduled" &&
        r.status === "queued"
    ).length;
  }, [runs, automationId]);

  const timeUntilNextRun = useMemo(() => {
    if (!nextRunAt) return null;
    const now = new Date();
    const next = new Date(nextRunAt);
    const diffMs = next.getTime() - now.getTime();
    if (diffMs <= 0) return "곧 시작";
    const minutes = Math.floor(diffMs / 60000);
    const hours = Math.floor(minutes / 60);
    if (hours > 24) {
      const days = Math.floor(hours / 24);
      return `${days}일 ${hours % 24}시간 후`;
    }
    if (hours > 0) return `${hours}시간 ${minutes % 60}분 후`;
    return `${minutes}분 후`;
  }, [nextRunAt]);

  const handleManualRunClick = () => {
    if (isCurrentlyRunning) return;
    onManualRun(automationId);
  };

  const getStatusColor = () => {
    if (isCurrentlyRunning) return "text-blue-500";
    if (latestRun?.status === "failed") return "text-red-500";
    if (latestRun?.status === "succeeded") return "text-green-500";
    return "text-gray-500";
  };

  const getStatusIcon = () => {
    if (isCurrentlyRunning) return <Clock className="w-4 h-4 animate-spin" />;
    if (latestRun?.status === "failed") return <AlertCircle className="w-4 h-4" />;
    if (latestRun?.status === "succeeded") return <CheckCircle2 className="w-4 h-4" />;
    return <Clock className="w-4 h-4" />;
  };

  return (
    <div
      className="schedio-scheduler"
      data-testid="schedio-scheduler"
      style={{
        border: "1px solid #e5e7eb",
        borderRadius: "8px",
        padding: "16px",
        backgroundColor: "#ffffff",
        fontFamily: "system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        className="scheduler-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "12px",
          cursor: "pointer",
        }}
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div
            className="scheduler-dot"
            data-testid="scheduler-dot"
            style={{
              width: "10px",
              height: "10px",
              borderRadius: "50%",
              backgroundColor: isCurrentlyRunning ? "#3b82f6" : "#9ca3af",
            }}
          />
          <h3
            className="scheduler-name"
            data-testid="scheduler-name"
            style={{ margin: 0, fontSize: "14px", fontWeight: 600 }}
          >
            {name}
          </h3>
        </div>
        <span
          className="scheduler-badge"
          data-testid="scheduler-badge"
          style={{
            padding: "2px 8px",
            borderRadius: "12px",
            backgroundColor: "#f3f4f6",
            fontSize: "12px",
            color: "#6b7280",
          }}
        >
          {scheduleLabel}
        </span>
      </div>

      <div
        className="scheduler-content"
        data-testid="scheduler-content"
        style={{
          display: isExpanded ? "block" : "none",
        }}
      >
        <div
          className="scheduler-status"
          data-testid="scheduler-status"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "12px",
            padding: "8px",
            backgroundColor: "#f9fafb",
            borderRadius: "6px",
          }}
        >
          {getStatusIcon()}
          <span
            className={`status-text ${getStatusColor()}`}
            data-testid="status-text"
            style={{ fontSize: "13px" }}
          >
            {isCurrentlyRunning
              ? "실행 중..."
              : latestRun?.status === "failed"
              ? "실패"
              : latestRun?.status === "succeeded"
              ? "완료"
              : "대기 중"}
          </span>
          {latestRun?.completedAt && (
            <span style={{ fontSize: "11px", color: "#9ca3af", marginLeft: "auto" }}>
              완료: {new Date(latestRun.completedAt).toLocaleTimeString("ko-KR")}
            </span>
          )}
        </div>

        <div
          className="scheduler-info"
          data-testid="scheduler-info"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "8px",
            marginBottom: "12px",
          }}
        >
          <div
            className="info-item"
            data-testid="info-next-run"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <Clock className="w-4 h-4 text-gray-500" />
            <span style={{ fontSize: "12px", color: "#6b7280" }}>다음 실행:</span>
            <span
              className="info-value"
              data-testid="next-run-value"
              style={{ fontSize: "12px", fontWeight: 500 }}
            >
              {formattedNextRun}
            </span>
          </div>
          <div
            className="info-item"
            data-testid="info-time-remaining"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <Clock className="w-4 h-4 text-gray-500" />
            <span style={{ fontSize: "12px", color: "#6b7280" }}>남은 시간:</span>
            <span
              className="info-value"
              data-testid="time-remaining-value"
              style={{ fontSize: "12px", fontWeight: 500 }}
            >
              {timeUntilNextRun || "곧 시작"}
            </span>
          </div>
          <div
            className="info-item"
            data-testid="info-pending"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <CheckCircle2 className="w-4 h-4 text-gray-500" />
            <span style={{ fontSize: "12px", color: "#6b7280" }}>대기 중:</span>
            <span
              className="info-value"
              data-testid="pending-value"
              style={{ fontSize: "12px", fontWeight: 500 }}
            >
              {pendingCount}
            </span>
          </div>
          <div
            className="info-item"
            data-testid="info-last-run"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            <CheckCircle2 className="w-4 h-4 text-gray-500" />
            <span style={{ fontSize: "12px", color: "#6b7280" }}>마지막 실행:</span>
            <span
              className="info-value"
              data-testid="last-run-value"
              style={{ fontSize: "12px", fontWeight: 500 }}
            >
              {latestRun?.startedAt
                ? new Date(latestRun.startedAt).toLocaleTimeString("ko-KR")
                : "없음"}
            </span>
          </div>
        </div>

        {isExpanded && (
          <div
            className="scheduler-history"
            data-testid="scheduler-history"
            style={{
              marginTop: "12px",
              borderTop: "1px solid #e5e7eb",
              paddingTop: "12px",
            }}
          >
            <h4
              style={{
                margin: "0 0 8px 0",
                fontSize: "12px",
                fontWeight: 600,
                color: "#6b7280",
              }}
            >
              실행 이력
            </h4>
            <div
              className="history-list"
              data-testid="history-list"
              style={{
                maxHeight: "150px",
                overflowY: "auto",
              }}
            >
              {runs
                .filter((r) => r.automationId === automationId)
                .sort((a, b) =>
                  new Date(b.startedAt || 0).getTime() -
                  new Date(a.startedAt || 0).getTime()
                )
                .slice(0, 5)
                .map((run) => (
                  <div
                    key={run.id}
                    className="history-item"
                    data-testid={`history-item-${run.id}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "4px 0",
                      borderBottom: "1px solid #f3f4f6",
                      fontSize: "11px",
                    }}
                  >
                    <span>
                      {run.trigger === "manual" ? "수동" : "자동"} 실행
                      {run.startedAt && (
                        <span style={{ color: "#9ca3af" }}>
                          {" "}
                          · {new Date(run.startedAt).toLocaleTimeString("ko-KR")}
                        </span>
                      )}
                    </span>
                    <span
                      style={{
                        color:
                          run.status === "running"
                            ? "#3b82f6"
                            : run.status === "failed"
                            ? "#ef4444"
                            : run.status === "succeeded"
                            ? "#22c55e"
                            : "#6b7280",
                      }}
                    >
                      {run.status}
                    </span>
                    {run.status === "failed" && (
                      <button
                        onClick={() => onRetryRun(run.id)}
                        data-testid={`retry-button-${run.id}`}
                        style={{
                          padding: "2px 6px",
                          fontSize: "10px",
                          backgroundColor: "#ef4444",
                          color: "#ffffff",
                          border: "none",
                          borderRadius: "4px",
                          cursor: "pointer",
                        }}
                      >
                        재시도
                      </button>
                    )}
                  </div>
                ))}
              {runs.filter((r) => r.automationId === automationId).length === 0 && (
                <p
                  data-testid="no-history"
                  style={{
                    fontSize: "12px",
                    color: "#9ca3af",
                    textAlign: "center",
                    padding: "8px",
                  }}
                >
                  실행 이력이 없습니다
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="scheduler-actions" style={{ marginTop: "12px" }}>
        <button
          onClick={handleManualRunClick}
          disabled={isCurrentlyRunning}
          data-testid="manual-run-button"
          style={{
            width: "100%",
            padding: "8px",
            border: "none",
            borderRadius: "6px",
            backgroundColor: isCurrentlyRunning ? "#e5e7eb" : "#3b82f6",
            color: isCurrentlyRunning ? "#9ca3af" : "#ffffff",
            fontSize: "13px",
            fontWeight: 500,
            cursor: isCurrentlyRunning ? "not-allowed" : "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "6px",
          }}
        >
          <Play className="w-4 h-4" />
          {isCurrentlyRunning ? "실행 중..." : "수동 실행"}
        </button>
      </div>
    </div>
  );
}
