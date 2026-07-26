"use client";

import { ArchiveX, Check, GitCompareArrows, LoaderCircle, RefreshCcw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { schedioApi } from "@/lib/client/schedioApi";
import type { ApprovalInboxItem } from "@/types/platform";

export function ApprovalInbox({
  onChanged,
  onMessage,
}: {
  onChanged: (automationId: string) => Promise<void>;
  onMessage: (message: string, tone?: "success" | "error") => void;
}) {
  const [items, setItems] = useState<ApprovalInboxItem[]>([]);
  const [busyId, setBusyId] = useState("");
  const load = useCallback(async () => {
    try {
      setItems((await schedioApi.approvals()).items);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "승인함을 불러오지 못했습니다.", "error");
    }
  }, [onMessage]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  async function resolve(item: ApprovalInboxItem, action: "approve" | "reject" | "rebase" | "supersede") {
    setBusyId(item.proposal.id);
    try {
      if (action === "approve") await schedioApi.approveMemoryMutation(item.automationId, item.proposal.id);
      if (action === "reject") await schedioApi.rejectMemoryMutation(item.automationId, item.proposal.id);
      if (action === "rebase") await schedioApi.rebaseMemoryMutation(item.automationId, item.proposal.id);
      if (action === "supersede") await schedioApi.supersedeMemoryMutation(item.automationId, item.proposal.id);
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

  return (
    <section className="panel approval-inbox" aria-labelledby="approval-inbox-title">
      <header>
        <div>
          <span>Approval Inbox</span>
          <h2 id="approval-inbox-title">메모리 변경 승인함</h2>
        </div>
        <strong>{items.length}건</strong>
      </header>
      {items.length ? (
        <div className="approval-inbox-list">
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
              <details>
                <summary><GitCompareArrows size={14} aria-hidden="true" /> 전후 diff와 프롬프트 영향</summary>
                <pre>{JSON.stringify({
                  before: item.proposal.preview.before,
                  after: item.proposal.preview.after,
                  promptImpact: item.proposal.preview.promptImpact,
                }, null, 2)}</pre>
              </details>
              {item.proposal.status === "pending" ? (
                <div className="approval-inbox-actions">
                  <button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={() => void resolve(item, "reject")}>
                    <X size={14} aria-hidden="true" /> 거절
                  </button>
                  <button type="button" className="primary-button" disabled={Boolean(busyId)} onClick={() => void resolve(item, "approve")}>
                    {busyId === item.proposal.id ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} 승인
                  </button>
                  <button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={() => void resolve(item, "rebase")}>
                    <RefreshCcw size={14} aria-hidden="true" /> 현재 버전으로 재작성
                  </button>
                </div>
              ) : (
                <div className="approval-inbox-actions">
                  <button type="button" className="secondary-button" disabled={Boolean(busyId)} onClick={() => void resolve(item, "supersede")}>
                    <ArchiveX size={14} aria-hidden="true" /> 대체 종료
                  </button>
                  <button type="button" className="primary-button" disabled={Boolean(busyId)} onClick={() => void resolve(item, "rebase")}>
                    {busyId === item.proposal.id ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <RefreshCcw size={14} aria-hidden="true" />} 현재 버전으로 재작성
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : <p className="empty-state">검토할 메모리 변경 제안이 없습니다.</p>}
    </section>
  );
}
