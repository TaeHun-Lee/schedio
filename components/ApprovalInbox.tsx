"use client";

import {
  ArchiveX,
  Check,
  CheckCircle2,
  CircleAlert,
  GitCompareArrows,
  Inbox,
  LoaderCircle,
  RefreshCcw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { schedioApi } from "@/lib/client/schedioApi";
import type { ApprovalInboxItem } from "@/types/platform";
import { AccessibleActionSheet } from "./AccessibleActionSheet";

type ApprovalRequestState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: ApprovalInboxItem[] };

export function ApprovalInbox({
  onChanged,
  onMessage,
  refreshToken,
}: {
  onChanged: (automationId: string) => Promise<void>;
  onMessage: (message: string, tone?: "success" | "error") => void;
  refreshToken?: string;
}) {
  const [requestState, setRequestState] = useState<ApprovalRequestState>({ status: "loading" });
  const [selectedItem, setSelectedItem] = useState<ApprovalInboxItem>();
  const [busyId, setBusyId] = useState("");
  const items = requestState.status === "ready" ? requestState.items : [];
  const load = useCallback(async () => {
    setRequestState({ status: "loading" });
    try {
      setRequestState({ status: "ready", items: (await schedioApi.approvals()).items });
    } catch (error) {
      const message = error instanceof Error ? error.message : "승인함을 불러오지 못했습니다.";
      setRequestState({ status: "error", message });
      onMessage(message, "error");
    }
  }, [onMessage]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load, refreshToken]);

  async function resolve(item: ApprovalInboxItem, action: "approve" | "reject" | "rebase" | "supersede") {
    setBusyId(item.proposal.id);
    try {
      if (action === "approve") await schedioApi.approveMemoryMutation(item.automationId, item.proposal.id);
      if (action === "reject") await schedioApi.rejectMemoryMutation(item.automationId, item.proposal.id);
      if (action === "rebase") await schedioApi.rebaseMemoryMutation(item.automationId, item.proposal.id);
      if (action === "supersede") await schedioApi.supersedeMemoryMutation(item.automationId, item.proposal.id);
      setSelectedItem(undefined);
      await Promise.all([load(), onChanged(item.automationId)]);
      onMessage({
        approve: "변경 제안을 승인했습니다.",
        reject: "변경 제안을 거절했습니다.",
        rebase: "현재 버전을 기준으로 새 제안을 만들었습니다.",
        supersede: "변경 제안을 대체 종료했습니다.",
      }[action]);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "승인 작업을 완료하지 못했습니다.", "error");
    } finally {
      setBusyId("");
    }
  }

  const approvalActions = selectedItem ? selectedItem.proposal.status === "pending" ? (
    <>
      <button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={() => void resolve(selectedItem, "reject")}>
        <X size={14} aria-hidden="true" /> 거절
      </button>
      <button type="button" className="primary-button" disabled={Boolean(busyId)} onClick={() => void resolve(selectedItem, "approve")}>
        {busyId === selectedItem.proposal.id ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} 승인
      </button>
      <button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={() => void resolve(selectedItem, "rebase")}>
        <RefreshCcw size={14} aria-hidden="true" /> 현재 버전으로 재작성
      </button>
    </>
  ) : (
    <>
      <button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={() => void resolve(selectedItem, "supersede")}>
        <ArchiveX size={14} aria-hidden="true" /> 대체 종료
      </button>
      <button type="button" className="primary-button" disabled={Boolean(busyId)} onClick={() => void resolve(selectedItem, "rebase")}>
        {busyId === selectedItem.proposal.id ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <RefreshCcw size={14} aria-hidden="true" />} 현재 버전으로 재작성
      </button>
    </>
  ) : null;

  return (
    <section
      className="panel approval-inbox"
      aria-labelledby="approval-inbox-title"
      aria-busy={requestState.status === "loading"}
    >
      <header className="approval-inbox-header">
        <div className="approval-inbox-title">
          <span className="approval-inbox-icon" aria-hidden="true">
            <Inbox size={20} />
          </span>
          <div className="approval-inbox-heading-copy">
            <span>승인 대기</span>
            <h2 id="approval-inbox-title">메모리 변경 승인함</h2>
            <p>변경 전후와 다음 실행 영향을 확인한 뒤 메모리에 적용합니다.</p>
          </div>
        </div>
        <strong
          className="approval-inbox-count"
          aria-label={requestState.status === "ready" ? `승인 대기 ${items.length}건` : "승인 대기 건수 불러오는 중"}
        >
          <span>{requestState.status === "ready" ? items.length : "—"}</span>
          {requestState.status === "ready" ? "건" : null}
        </strong>
      </header>

      {requestState.status === "loading" ? (
        <div className="approval-request-state" role="status" data-testid="approval-loading">
          <span className="approval-state-icon approval-state-loading" aria-hidden="true">
            <LoaderCircle className="spin" size={20} />
          </span>
          <div>
            <h3>변경 제안을 불러오는 중입니다</h3>
            <p>승인 대기 중인 메모리 변경을 안전하게 확인하고 있습니다.</p>
          </div>
        </div>
      ) : requestState.status === "error" ? (
        <div className="approval-request-state approval-request-error" role="alert" data-testid="approval-error">
          <span className="approval-state-icon" aria-hidden="true">
            <CircleAlert size={20} />
          </span>
          <div>
            <h3>승인함을 불러오지 못했습니다</h3>
            <p>저장된 제안이 없다고 간주하지 않습니다.</p>
          </div>
          <small>{requestState.message}</small>
          <button className="secondary-button" type="button" onClick={() => void load()}>
            <RefreshCcw size={15} aria-hidden="true" /> 다시 시도
          </button>
        </div>
      ) : items.length ? (
        <div className="approval-inbox-list" data-testid="approval-populated">
          {items.map((item) => (
            <article key={item.proposal.id} className="approval-inbox-item">
              <div className="approval-inbox-item-copy">
                <div className="approval-inbox-item-meta">
                  <span>{item.automationName}</span>
                  <span>{item.proposal.proposalType}</span>
                  <span>{item.proposal.status}</span>
                </div>
                <h3>{item.proposal.preview.summary}</h3>
                <p className="approval-inbox-lineage">
                  source {item.proposal.source}
                  {item.proposal.runId ? ` · run ${item.proposal.runId}` : ""}
                  {item.proposal.resultItemId ? ` · item ${item.proposal.resultItemId}` : ""}
                </p>
                <p className="approval-inbox-expiry">만료 {new Date(item.proposal.expiresAt).toLocaleString("ko-KR")}</p>
                {item.proposal.conflictReason ? <p role="alert">충돌: {item.proposal.conflictReason}</p> : null}
              </div>
              <button
                type="button"
                className="secondary-button approval-diff-trigger"
                aria-haspopup="dialog"
                onClick={() => setSelectedItem(item)}
              >
                <GitCompareArrows size={14} aria-hidden="true" /> 전후 diff와 승인 열기
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div
          className="approval-request-state approval-request-empty"
          role="status"
          data-testid="approval-empty"
        >
          <span className="approval-state-icon" aria-hidden="true">
            <CheckCircle2 size={22} />
          </span>
          <div>
            <h3>검토할 변경 제안이 없습니다</h3>
            <p>모든 변경이 정리되어 있습니다. 새 제안이 생기면 변경 전후와 다음 실행 영향을 여기에서 확인할 수 있습니다.</p>
          </div>
        </div>
      )}

      {selectedItem ? (
        <AccessibleActionSheet
          title={`${selectedItem.automationName} 변경 제안`}
          description={`${selectedItem.proposal.proposalType} · ${selectedItem.proposal.status} · ${selectedItem.proposal.preview.summary}`}
          onClose={() => setSelectedItem(undefined)}
          testId="approval-diff-sheet"
          footer={approvalActions}
        >
          <div className="approval-diff-content">
            <p>{selectedItem.proposal.preview.promptImpact}</p>
            <pre>{JSON.stringify({
              before: selectedItem.proposal.preview.before,
              after: selectedItem.proposal.preview.after,
              promptImpact: selectedItem.proposal.preview.promptImpact,
            }, null, 2)}</pre>
          </div>
        </AccessibleActionSheet>
      ) : null}
    </section>
  );
}
