"use client";

import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileText,
  History,
  Lightbulb,
  LoaderCircle,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { memoryStatusLabels } from "@/lib/promptCompiler";
import type {
  Automation,
  ExecutionRun,
  MemoryEvent,
  MemoryRecord,
  MemorySnapshot,
  MemoryStatus,
  MemoryMutationProposal,
  PendingMemoryUpdate,
  PromptVersion,
  ResultItem,
  RunStatus,
} from "@/types/automation";
import type { ScheduleItem } from "@/types/schedule";

const updateActions: Array<{ status: MemoryStatus; label: string }> = [
  { status: "tracking", label: "계속 추적" },
  { status: "important", label: "중요" },
  { status: "in_progress", label: "진행 중" },
  { status: "blocked", label: "차단" },
  { status: "resolved", label: "완료" },
  { status: "ignored", label: "제외" },
];

const runStatusLabels: Record<RunStatus, string> = {
  queued: "대기 중",
  running: "실행 중",
  succeeded: "완료",
  failed: "실패",
  review_required: "검토 필요",
  canceled: "취소됨",
};

function formatDuration(durationMs?: number) {
  if (durationMs === undefined) return "--:--";
  const minutes = Math.floor(durationMs / 60000).toString().padStart(2, "0");
  const seconds = Math.floor((durationMs % 60000) / 1000).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function ResultItemCard({
  item,
  memoryRecord,
  onProposeUpdate,
}: {
  item: ResultItem;
  memoryRecord?: MemoryRecord;
  onProposeUpdate: (item: ResultItem, status: MemoryStatus) => void;
}) {
  const currentStatus = memoryRecord?.managementState ?? item.memoryStatus ?? "tracking";

  return (
    <article className={`result-item-card result-tone-${item.tone}`} data-testid={`result-item-${item.id}`}>
      <div className="result-item-heading">
        <div>
          <span className="result-subject">{item.subject}</span>
          <h4>{item.title}</h4>
        </div>
        <span className={`memory-status-pill memory-${currentStatus}`}>
          {memoryStatusLabels[currentStatus]}
        </span>
      </div>
      <p>{item.summary}</p>
      <div className="result-item-actions" aria-label={`${item.subject} 다음 실행 상태 변경`}>
        {updateActions.map((action) => (
          <button
            type="button"
            key={action.status}
            className={currentStatus === action.status ? "active" : ""}
            onClick={() => onProposeUpdate(item, action.status)}
            aria-pressed={currentStatus === action.status}
            data-testid={`memory-action-${item.id}-${action.status}`}
          >
            {currentStatus === action.status ? <Check size={12} aria-hidden="true" /> : null}
            {action.label}
          </button>
        ))}
      </div>
    </article>
  );
}

function PendingUpdatePanel({
  update,
  isSaving,
  onNoteChange,
  onApply,
  onCancel,
}: {
  update: PendingMemoryUpdate;
  isSaving: boolean;
  onNoteChange: (note: string) => void;
  onApply: () => void;
  onCancel: () => void;
}) {
  return (
    <section className="memory-update-preview" aria-labelledby="memory-update-title" data-testid="memory-update-preview">
      <div className="memory-update-kicker">
        <Sparkles size={15} aria-hidden="true" />
        피드백 변경 작성
      </div>
      <h3 id="memory-update-title">{update.subject}</h3>
      <div className="memory-status-change">
        <span>{memoryStatusLabels[update.previousStatus]}</span>
        <ArrowRight size={15} aria-hidden="true" />
        <strong>{memoryStatusLabels[update.nextStatus]}</strong>
      </div>
      <label className="memory-note-field">
        <span>사용자 메모</span>
        <textarea
          rows={3}
          value={update.nextNote ?? ""}
          onChange={(event) => onNoteChange(event.target.value)}
          placeholder="다음 실행에서 참고할 내용을 입력하세요."
        />
      </label>
      <div className="prompt-impact">
        <span>서버 검증 전 예상 영향</span>
        <p>{update.promptImpact}</p>
      </div>
      <div className="memory-update-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSaving}>취소</button>
        <button className="primary-button" type="button" onClick={onApply} disabled={isSaving} data-testid="preview-memory-update">
          {isSaving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
          {isSaving ? "검증 중" : "서버 미리보기"}
        </button>
      </div>
    </section>
  );
}

function ServerProposalPanel({
  proposal,
  isSaving,
  onApprove,
  onReject,
}: {
  proposal: MemoryMutationProposal;
  isSaving: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <section className="memory-update-preview" data-testid="server-proposal-preview" aria-label="서버 변경 미리보기">
      <div className="memory-update-kicker"><Sparkles size={15} aria-hidden="true" /> 서버 검증 완료</div>
      <h3>{proposal.preview.summary}</h3>
      <p>Memory v{proposal.expectedMemoryVersion} 기준 · {proposal.status}</p>
      <div className="prompt-impact">
        <span>승인 후 다음 프롬프트 영향</span>
        <p>{proposal.preview.promptImpact}</p>
      </div>
      {proposal.preview.warnings.length ? (
        <ul>{proposal.preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
      ) : null}
      <details>
        <summary>변경 전후 JSON</summary>
        <pre>{JSON.stringify({ before: proposal.preview.before, after: proposal.preview.after }, null, 2)}</pre>
      </details>
      <div className="memory-update-actions">
        <button className="secondary-button" type="button" onClick={onReject} disabled={isSaving} data-testid="reject-server-proposal">거절</button>
        <button className="primary-button" type="button" onClick={onApprove} disabled={isSaving || proposal.status !== "pending"} data-testid="approve-server-proposal">
          {isSaving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
          승인하고 적용
        </button>
      </div>
    </section>
  );
}

function FeedbackComposer({
  isSaving,
  onPreview,
}: {
  isSaving: boolean;
  onPreview: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState("");
  return (
    <form
      className="memory-update-preview feedback-composer"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await onPreview(text)) setText("");
      }}
    >
      <div className="memory-update-kicker"><BookOpen size={15} aria-hidden="true" /> 자유형 피드백</div>
      <label className="memory-note-field">
        <span>다음 실행에서 기억할 내용</span>
        <textarea
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="해석하거나 추측하지 않고 원문 그대로 메모리에 보존합니다."
          data-testid="feedback-text"
          required
          maxLength={4000}
        />
      </label>
      <button className="primary-button" type="submit" disabled={isSaving || !text.trim()} data-testid="preview-free-text-feedback">
        {isSaving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
        서버 미리보기
      </button>
    </form>
  );
}

function MemoryContext({
  automation,
  memoryRecords,
  memorySnapshots,
  memoryEvents,
  promptVersions,
  promptPreview,
  runs,
  isRestoringMemory,
  onRestoreMemory,
}: {
  automation: Automation;
  memoryRecords: MemoryRecord[];
  memorySnapshots: MemorySnapshot[];
  memoryEvents: MemoryEvent[];
  promptVersions: PromptVersion[];
  promptPreview: string;
  runs: ExecutionRun[];
  isRestoringMemory: boolean;
  onRestoreMemory: (version: number) => void;
}) {
  const visibleRecords = memoryRecords.filter((record) => record.managementState !== "ignored");

  return (
    <div className="result-context-stack">
      <section className="context-card" aria-labelledby="memory-context-title">
        <div className="context-card-heading">
          <div>
            <BookOpen size={17} aria-hidden="true" />
            <h3 id="memory-context-title">다음 실행 메모리</h3>
          </div>
          <span>v{automation.memoryVersion}</span>
        </div>
        <div className="memory-context-list">
          {visibleRecords.map((record) => (
            <div className="memory-context-item" key={record.id}>
              <span className={`memory-dot memory-${record.managementState}`} aria-hidden="true" />
              <div>
                <strong>{record.label}</strong>
                <span>{memoryStatusLabels[record.managementState]}</span>
              </div>
            </div>
          ))}
          {!visibleRecords.length ? <small>활성 메모리가 없습니다.</small> : null}
        </div>
        <details className="prompt-preview-details">
          <summary>
            다음 실행 프롬프트 미리보기
            <ChevronRight size={15} aria-hidden="true" />
          </summary>
          <pre data-testid="compiled-prompt">{promptPreview}</pre>
        </details>
        <details className="prompt-preview-details version-history-details">
          <summary>
            메모리 버전과 변경 이력
            <ChevronRight size={15} aria-hidden="true" />
          </summary>
          <div className="version-history-list" data-testid="memory-version-history">
            {memorySnapshots.slice(0, 6).map((snapshot) => (
              <div className="version-history-row" key={snapshot.id}>
                <div>
                  <strong>Memory v{snapshot.version}</strong>
                  <span>
                    {snapshot.records.filter((record) => record.managementState !== "ignored").length}개 활성 레코드
                    · {snapshot.createdAt.slice(0, 10)}
                  </span>
                </div>
                {snapshot.version === automation.memoryVersion ? (
                  <small>현재</small>
                ) : (
                  <button
                    type="button"
                    onClick={() => onRestoreMemory(snapshot.version)}
                    disabled={isRestoringMemory}
                    aria-label={`Memory v${snapshot.version} 복원`}
                    data-testid={`restore-memory-v${snapshot.version}`}
                  >
                    복원
                  </button>
                )}
              </div>
            ))}
            <div className="memory-audit-summary">
              감사 이벤트 {memoryEvents.length}건 · Prompt 버전 {promptVersions.length}개
            </div>
          </div>
        </details>
      </section>

      <section className="context-card" aria-labelledby="run-history-title">
        <div className="context-card-heading">
          <div>
            <History size={17} aria-hidden="true" />
            <h3 id="run-history-title">실행 이력</h3>
          </div>
          <span>{runs.length}</span>
        </div>
        <div className="run-history-list">
          {runs.slice(0, 4).map((run, index) => (
            <div className="run-history-item" key={run.id}>
              <span className={`run-status-dot run-${run.status}`} aria-hidden="true" />
              <div>
                <strong>{index === 0 ? "최신 실행" : `${index + 1}번째 이전 실행`}</strong>
                <span>
                  Prompt v{run.promptVersion} · Memory v{run.memoryVersion}
                  {run.provider ? ` · ${run.provider === "openai" ? run.model ?? "OpenAI" : "시뮬레이터"}` : ""}
                </span>
              </div>
              <small>{run.status === "running" ? "실행 중" : formatDuration(run.durationMs)}</small>
            </div>
          ))}
          {!runs.length ? <small>실행 이력이 없습니다.</small> : null}
        </div>
      </section>
    </div>
  );
}

function EmptyResult({ schedule }: { schedule: ScheduleItem }) {
  return (
    <div className="result-empty-state">
      <span><Clock3 size={23} aria-hidden="true" /></span>
      <h3>{schedule.title}</h3>
      <p>아직 완료된 실행 결과가 없습니다.</p>
      <dl>
        <div><dt>다음 실행</dt><dd>{schedule.displayDate} {schedule.time}</dd></div>
        <div><dt>반복</dt><dd>{schedule.recurrence}</dd></div>
        <div><dt>모델</dt><dd>{schedule.model}</dd></div>
      </dl>
    </div>
  );
}

interface ResultWorkspaceProps {
  schedule: ScheduleItem;
  automation?: Automation;
  run?: ExecutionRun;
  runs: ExecutionRun[];
  memoryRecords: MemoryRecord[];
  memorySnapshots: MemorySnapshot[];
  memoryEvents: MemoryEvent[];
  promptVersions: PromptVersion[];
  promptPreview: string;
  pendingUpdate: PendingMemoryUpdate | null;
  pendingProposal: MemoryMutationProposal | null;
  memoryMutationProposals: MemoryMutationProposal[];
  isRunning: boolean;
  isSavingMemory: boolean;
  isRestoringMemory: boolean;
  onRun: () => void;
  onProposeUpdate: (item: ResultItem, status: MemoryStatus) => void;
  onPendingNoteChange: (note: string) => void;
  onPreviewPendingUpdate: () => void;
  onPreviewFreeTextFeedback: (text: string) => Promise<boolean>;
  onReviewProposal: (proposal: MemoryMutationProposal) => void;
  onApprovePendingProposal: (proposalId: string) => void;
  onRejectPendingProposal: (proposalId: string) => void;
  onCancelPendingUpdate: () => void;
  onRestoreMemory: (version: number) => void;
  rawOutput?: string;
  isRawLoading?: boolean;
  onLoadRaw?: () => void;
}

export function ResultWorkspace({
  schedule,
  automation,
  run,
  runs,
  memoryRecords,
  memorySnapshots,
  memoryEvents,
  promptVersions,
  promptPreview,
  pendingUpdate,
  pendingProposal,
  memoryMutationProposals,
  isRunning,
  isSavingMemory,
  isRestoringMemory,
  onRun,
  onProposeUpdate,
  onPendingNoteChange,
  onPreviewPendingUpdate,
  onPreviewFreeTextFeedback,
  onReviewProposal,
  onApprovePendingProposal,
  onRejectPendingProposal,
  onCancelPendingUpdate,
  onRestoreMemory,
  rawOutput,
  isRawLoading,
  onLoadRaw,
}: ResultWorkspaceProps) {
  const resultRun = run?.artifact ? run : runs.find((candidate) => candidate.artifact);
  const result = resultRun?.artifact?.structuredResult;
  const visibleStatus: RunStatus = isRunning ? "running" : run?.status ?? "queued";

  return (
    <section className="result-workspace" aria-labelledby="selected-result-title">
      <div className="result-titlebar">
        <div>
          <span>선택한 자동화 결과</span>
          <h2 id="selected-result-title">{schedule.title}</h2>
        </div>
        {automation ? (
          <button
            className="primary-button run-button"
            type="button"
            onClick={onRun}
            disabled={isRunning}
            data-testid="manual-run-button"
          >
            {isRunning
              ? <LoaderCircle className="spin" size={16} aria-hidden="true" />
              : <Play size={15} fill="currentColor" aria-hidden="true" />}
            {isRunning ? "실행 중" : "지금 실행"}
          </button>
        ) : null}
      </div>

      {automation ? (
        <div
          className="run-metadata-bar"
          tabIndex={0}
          aria-label="실행 메타데이터, 가로로 스크롤할 수 있습니다"
        >
          <span className={`run-state-badge run-${visibleStatus}`}>{runStatusLabels[visibleStatus]}</span>
          <span>
            <Clock3 size={14} aria-hidden="true" />
            {run?.startedAt || run?.scheduledFor
              ? new Date(run.startedAt ?? run.scheduledFor ?? "").toLocaleString("ko-KR", {
                  timeZone: automation.timezone,
                })
              : new Date(automation.nextRunAt).toLocaleString("ko-KR", {
                  timeZone: automation.timezone,
                })}
          </span>
          <span>
            <Bot size={14} aria-hidden="true" />
            {run?.provider === "simulator" ? "명시적 시뮬레이터" : run?.model ?? automation.model}
          </span>
          <span>Prompt v{run?.promptVersion ?? automation.promptVersion}</span>
          <span>Memory v{run?.memoryVersion ?? automation.memoryVersion}</span>
          <span>{formatDuration(run?.durationMs)}</span>
        </div>
      ) : null}

      {!automation || !result ? (
        <>
          {run?.status === "failed" ? (
            <div className="run-failure-banner result-empty-failure" role="alert">
              <CircleAlert size={17} aria-hidden="true" />
              <div>
                <strong>최근 실행이 실패했습니다.</strong>
                <span>{run.errorCode ?? "RUN_FAILED"} · {run.errorMessage ?? "실행 이력에서 원인과 복구 방법을 확인하세요."}</span>
              </div>
            </div>
          ) : null}
          <EmptyResult schedule={schedule} />
        </>
      ) : (
        <div className="result-layout">
          <article className="result-document" aria-label="구조화된 실행 결과">
            {isRunning ? (
              <div className="running-banner" role="status">
                <LoaderCircle className="spin" size={17} aria-hidden="true" />
                고정된 Prompt v{run?.promptVersion ?? automation.promptVersion}와
                Memory v{run?.memoryVersion ?? automation.memoryVersion}로 실행하고 있습니다.
              </div>
            ) : null}

            {run?.status === "failed" ? (
              <div className="run-failure-banner" role="alert">
                <CircleAlert size={17} aria-hidden="true" />
                <div>
                  <strong>최근 실행이 실패했습니다.</strong>
                  <span>{run.errorCode ?? "RUN_FAILED"} · {run.errorMessage ?? "실행 이력에서 원인과 복구 방법을 확인하세요."}</span>
                </div>
              </div>
            ) : null}

            <header className="result-hero">
              <span><Sparkles size={15} aria-hidden="true" /> 이번 실행의 결론</span>
              <h3>{result.headline}</h3>
              <p>{result.executiveSummary}</p>
            </header>

            {resultRun?.artifact?.validationSummary ? (
              <section className="result-validation" aria-label="결과 신뢰성 검증">
                <div><strong>{resultRun.artifact.validationSummary.schemaValid ? "Schema 통과" : "Schema 검토 필요"}</strong><span>Validator {resultRun.artifact.validationSummary.validatorVersion}</span></div>
                <div><strong>인용 커버리지 {Math.round(resultRun.artifact.validationSummary.citationCoverage * 100)}%</strong><span>{resultRun.artifact.validationSummary.citedClaimCount}/{resultRun.artifact.validationSummary.claimCount} claims</span></div>
                <div><strong>누락 근거 {resultRun.artifact.validationSummary.missingEvidenceIds.length}개</strong><span>오래된 근거 {resultRun.artifact.validationSummary.staleEvidenceIds.length}개</span></div>
                {resultRun.artifact.validationSummary.warnings.length ? <ul>{resultRun.artifact.validationSummary.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
              </section>
            ) : null}

            <section className="result-section" aria-labelledby="changes-title">
              <div className="result-section-title">
                <RotateCcw size={17} aria-hidden="true" />
                <div><h3 id="changes-title">이전 실행 이후 변경점</h3><span>{result.changes.length}개 변화</span></div>
              </div>
              <div className="result-item-list">
                {result.changes.map((item) => (
                  <ResultItemCard
                    key={item.id}
                    item={item}
                    memoryRecord={memoryRecords.find((memory) => (
                      memory.id === item.memoryRecordId || memory.label === item.subject
                    ))}
                    onProposeUpdate={onProposeUpdate}
                  />
                ))}
              </div>
            </section>

            <section className="result-section" aria-labelledby="findings-title">
              <div className="result-section-title">
                <Lightbulb size={17} aria-hidden="true" />
                <div><h3 id="findings-title">주요 발견</h3><span>판단에 필요한 핵심 맥락</span></div>
              </div>
              <div className="result-item-list">
                {result.findings.map((item) => (
                  <ResultItemCard
                    key={item.id}
                    item={item}
                    memoryRecord={memoryRecords.find((memory) => (
                      memory.id === item.memoryRecordId || memory.label === item.subject
                    ))}
                    onProposeUpdate={onProposeUpdate}
                  />
                ))}
              </div>
            </section>

            <section className="result-section" aria-labelledby="actions-title">
              <div className="result-section-title">
                <CircleAlert size={17} aria-hidden="true" />
                <div><h3 id="actions-title">권장 행동</h3><span>지금 확인하거나 실행할 항목</span></div>
              </div>
              <div className="action-list">
                {result.actionItems.map((item, index) => (
                  <div className="action-row" key={item.id}>
                    <span>{index + 1}</span>
                    <div><strong>{item.title}</strong><p>{item.description}</p></div>
                    <small className={`priority-${item.priority}`}>
                      {item.priority === "high" ? "높음" : item.priority === "medium" ? "보통" : "낮음"}
                    </small>
                  </div>
                ))}
              </div>
            </section>

            {result.nextRunSuggestions.length ? (
              <section className="result-section" aria-labelledby="suggestions-title">
                <div className="result-section-title">
                  <Sparkles size={17} aria-hidden="true" />
                  <div>
                    <h3 id="suggestions-title">다음 실행 메모리 제안</h3>
                    <span>사용자 승인 전에는 적용되지 않습니다</span>
                  </div>
                </div>
                <div className="memory-suggestion-list">
                  {result.nextRunSuggestions.map((suggestion) => {
                    const persistedProposal = memoryMutationProposals.find((proposal) => (
                      proposal.runId === resultRun?.id
                        && proposal.resultItemId === suggestion.id
                        && proposal.source === "result_suggestion"
                    ));
                    return (
                      <div className="memory-suggestion-row" key={suggestion.id}>
                        <div>
                          <strong>{suggestion.subject} · {memoryStatusLabels[suggestion.recommendedStatus]}</strong>
                          <p>{suggestion.rationale}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => persistedProposal && onReviewProposal(persistedProposal)}
                          disabled={!persistedProposal || persistedProposal.status !== "pending"}
                          data-testid={`memory-suggestion-${suggestion.id}`}
                        >
                          {persistedProposal?.status === "pending" ? "승인 검토" : persistedProposal?.status ?? "제안 준비 중"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <section className="result-section" aria-labelledby="sources-title">
              <div className="result-section-title">
                <FileText size={17} aria-hidden="true" />
                <div><h3 id="sources-title">근거와 출처</h3><span>{result.sources.length}개 자료</span></div>
              </div>
              <div className="source-list">
                {result.sources.map((source) => (
                  <div className="source-row" key={source.id}>
                    <span>{source.publisher}</span>
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                    ) : <strong>{source.title}</strong>}
                    <time>{source.publishedAt}</time>
                  </div>
                ))}
              </div>
            </section>

            <details
              className="result-detail-disclosure"
              onToggle={(event) => {
                if (event.currentTarget.open && !rawOutput) onLoadRaw?.();
              }}
            >
              <summary>전체 상세 결과와 원본 보기 <ChevronRight size={15} aria-hidden="true" /></summary>
              <p>{result.detail}</p>
              <pre>{isRawLoading ? "원본을 불러오는 중…" : rawOutput ?? "원본을 불러오지 못했습니다."}</pre>
            </details>
          </article>

          <aside className="result-context" aria-label="다음 실행 컨텍스트">
            {pendingProposal ? (
              <ServerProposalPanel
                proposal={pendingProposal}
                isSaving={isSavingMemory}
                onApprove={() => onApprovePendingProposal(pendingProposal.id)}
                onReject={() => onRejectPendingProposal(pendingProposal.id)}
              />
            ) : pendingUpdate ? (
              <PendingUpdatePanel
                update={pendingUpdate}
                isSaving={isSavingMemory}
                onNoteChange={onPendingNoteChange}
                onApply={onPreviewPendingUpdate}
                onCancel={onCancelPendingUpdate}
              />
            ) : (
              <div className="context-guidance">
                <Sparkles size={17} aria-hidden="true" />
                <div>
                  <strong>결과가 다음 실행의 입력이 됩니다</strong>
                  <p>결과 항목의 상태를 선택하면 실제 반영 전 프롬프트 영향을 먼저 보여드립니다.</p>
                </div>
              </div>
            )}
            {!pendingProposal && !pendingUpdate ? (
              <FeedbackComposer isSaving={isSavingMemory} onPreview={onPreviewFreeTextFeedback} />
            ) : null}
            <MemoryContext
              automation={automation}
              memoryRecords={memoryRecords}
              memorySnapshots={memorySnapshots}
              memoryEvents={memoryEvents}
              promptVersions={promptVersions}
              promptPreview={promptPreview}
              runs={runs}
              isRestoringMemory={isRestoringMemory}
              onRestoreMemory={onRestoreMemory}
            />
          </aside>
        </div>
      )}
    </section>
  );
}
