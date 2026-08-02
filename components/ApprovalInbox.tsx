"use client";

import { ArchiveX, Check, GitCompareArrows, LoaderCircle, RefreshCcw, X } from "lucide-react";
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
      <header>
        <div>
          <span>Approval Inbox</span>
          <h2 id="approval-inbox-title">메모리 변경 승인함</h2>
        </div>
        <strong>{requestState.status === "ready" ? `${items.length}건` : "—"}</strong>
      </header>

      {requestState.status === "loading" ? (
        <div className="approval-request-state" role="status" data-testid="approval-loading">
          <LoaderCircle className="spin" size={18} aria-hidden="true" />
          <p>승인할 변경 제안을 불러오는 중입니다.</p>
        </div>
      ) : requestState.status === "error" ? (
        <div className="approval-request-state approval-request-error" role="alert" data-testid="approval-error">
          <p>승인함을 불러오지 못했습니다. 저장된 제안이 없다고 간주하지 않습니다.</p>
          <small>{requestState.message}</small>
          <button className="secondary-button" type="button" onClick={() => void load()}>
            <RefreshCcw size={15} aria-hidden="true" /> 다시 시도
          </button>
        </div>
      ) : items.length ? (
        <div className="approval-inbox-list" data-testid="approval-populated">
          {items.map((item) => (
            <article key={item.proposal.id} className="approval-inbox-item">
              <div>
                <small>{item.automationName} · {item.proposal.proposalType} · {item.proposal.status}</small>
                <h3>{item.proposal.preview.summary}</h3>
                <p>
                  source {item.proposal.source}
                  {item.proposal.runId ? ` · run ${item.proposal.runId}` : ""}
                  {item.proposal.resultItemId ? ` · item ${item.proposal.resultItemId}` : ""}
                </p>
                <p>만료 {new Date(item.proposal.expiresAt).toLocaleString("ko-KR")}</p>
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
        <p className="empty-state" data-testid="approval-empty">검토할 메모리 변경 제안이 없습니다.</p>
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
