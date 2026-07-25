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
import { memoryStatusLabels } from "@/lib/promptCompiler";
import type {
  Automation,
  ExecutionRun,
  MemoryEvent,
  MemoryItem,
  MemorySnapshot,
  MemoryStatus,
  PendingMemoryUpdate,
  PromptVersion,
  ResultItem,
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

function formatDuration(durationMs?: number) {
  if (durationMs === undefined) return "--:--";
  const minutes = Math.floor(durationMs / 60000).toString().padStart(2, "0");
  const seconds = Math.floor((durationMs % 60000) / 1000).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function ResultItemCard({
  item,
  memoryItem,
  onProposeUpdate,
}: {
  item: ResultItem;
  memoryItem?: MemoryItem;
  onProposeUpdate: (item: ResultItem, status: MemoryStatus) => void;
}) {
  const currentStatus = memoryItem?.status ?? item.memoryStatus ?? "tracking";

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
      <div className="result-item-actions" aria-label={`${item.subject} 상태 업데이트`}>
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
        다음 실행 반영 미리보기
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
        <span>다음 프롬프트 반영</span>
        <p>{update.promptImpact}</p>
      </div>
      <div className="memory-update-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={isSaving}>취소</button>
        <button className="primary-button" type="button" onClick={onApply} disabled={isSaving} data-testid="apply-memory-update">
          {isSaving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
          {isSaving ? "저장 중" : "메모리에 적용"}
        </button>
      </div>
    </section>
  );
}

function MemoryContext({
  automation,
  memoryItems,
  memorySnapshots,
  memoryEvents,
  promptVersions,
  promptPreview,
  runs,
  isRestoringMemory,
  onRestoreMemory,
}: {
  automation: Automation;
  memoryItems: MemoryItem[];
  memorySnapshots: MemorySnapshot[];
  memoryEvents: MemoryEvent[];
  promptVersions: PromptVersion[];
  promptPreview: string;
  runs: ExecutionRun[];
  isRestoringMemory: boolean;
  onRestoreMemory: (version: number) => void;
}) {
  const visibleItems = memoryItems.filter((item) => item.status !== "ignored");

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
          {visibleItems.map((item) => (
            <div className="memory-context-item" key={item.id}>
              <span className={`memory-dot memory-${item.status}`} aria-hidden="true" />
              <div>
                <strong>{item.subject}</strong>
                <span>{memoryStatusLabels[item.status]}</span>
              </div>
            </div>
          ))}
        </div>
        <details className="prompt-preview-details">
          <summary>
            다음 프롬프트 미리보기
            <ChevronRight size={15} aria-hidden="true" />
          </summary>
          <pre data-testid="compiled-prompt">{promptPreview}</pre>
        </details>
        <details className="prompt-preview-details version-history-details">
          <summary>
            메모리 버전·변경 이력
            <ChevronRight size={15} aria-hidden="true" />
          </summary>
          <div className="version-history-list" data-testid="memory-version-history">
            {memorySnapshots.slice(0, 6).map((snapshot) => (
              <div className="version-history-row" key={snapshot.id}>
                <div>
                  <strong>Memory v{snapshot.version}</strong>
                  <span>{snapshot.items.filter((item) => item.status !== "ignored").length}개 활성 항목 · {snapshot.createdAt.slice(0, 10)}</span>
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
            {memoryEvents.slice(0, 4).map((event) => {
              const subject = memoryItems.find((item) => item.id === event.memoryItemId)?.subject ?? "메모리 항목";
              return (
                <div className="memory-audit-row" key={event.id}>
                  <span>{event.eventType === "restore" ? "복원" : "변경"}</span>
                  <div><strong>{subject}</strong><small>사용자 · {event.createdAt.slice(0, 16).replace("T", " ")}</small></div>
                </div>
              );
            })}
          </div>
        </details>
        <details className="prompt-preview-details version-history-details">
          <summary>
            프롬프트 버전 비교
            <ChevronRight size={15} aria-hidden="true" />
          </summary>
          <div className="prompt-version-list" data-testid="prompt-version-history">
            {promptVersions.map((version) => (
              <article key={version.id}>
                <div><strong>Prompt v{version.version}</strong><span>{version.version === automation.promptVersion ? "현재" : "이전"}</span></div>
                <p>{version.instruction}</p>
                {version.changeReason ? <small>{version.changeReason}</small> : null}
              </article>
            ))}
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
  memoryItems: MemoryItem[];
  memorySnapshots: MemorySnapshot[];
  memoryEvents: MemoryEvent[];
  promptVersions: PromptVersion[];
  promptPreview: string;
  pendingUpdate: PendingMemoryUpdate | null;
  isRunning: boolean;
  isSavingMemory: boolean;
  isRestoringMemory: boolean;
  onRun: () => void;
  onProposeUpdate: (item: ResultItem, status: MemoryStatus) => void;
  onPendingNoteChange: (note: string) => void;
  onApplyPendingUpdate: () => void;
  onCancelPendingUpdate: () => void;
  onRestoreMemory: (version: number) => void;
  displayRaw: boolean;
}

export function ResultWorkspace({
  schedule,
  automation,
  run,
  runs,
  memoryItems,
  memorySnapshots,
  memoryEvents,
  promptVersions,
  promptPreview,
  pendingUpdate,
  isRunning,
  isSavingMemory,
  isRestoringMemory,
  onRun,
  onProposeUpdate,
  onPendingNoteChange,
  onApplyPendingUpdate,
  onCancelPendingUpdate,
  onRestoreMemory,
  displayRaw,
}: ResultWorkspaceProps) {
  const resultRun = run?.artifact ? run : runs.find((candidate) => candidate.artifact);
  const result = resultRun?.artifact?.structuredResult;
  const runStatusLabel = isRunning
    ? "실행 중"
    : run?.status === "succeeded"
      ? "완료"
      : run?.status === "failed"
        ? "실패"
        : run?.status === "review_required"
          ? "검토 필요"
          : "예정";

  return (
    <section className="panel result-workspace" aria-labelledby="selected-result-title">
      <div className="result-titlebar">
        <div>
          <span>선택된 실행 결과</span>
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
            {isRunning ? <LoaderCircle className="spin" size={16} aria-hidden="true" /> : <Play size={15} fill="currentColor" aria-hidden="true" />}
            {isRunning ? "실행 중" : "새로 실행"}
          </button>
        ) : null}
      </div>

      {automation ? (
        <div className="run-metadata-bar">
          <span className={`run-state-badge run-${isRunning ? "running" : run?.status ?? "queued"}`}>
            {runStatusLabel}
          </span>
          <span><Clock3 size={14} aria-hidden="true" /> 2025.05.20 09:00</span>
          <span>
            <Bot size={14} aria-hidden="true" />
            {run?.provider === "simulator" ? "결정론적 시뮬레이터" : run?.model ?? automation.model}
          </span>
          <span>Prompt v{automation.promptVersion}</span>
          <span>Memory v{automation.memoryVersion}</span>
          <span>{formatDuration(run?.durationMs)}</span>
        </div>
      ) : null}

      {!automation || !result ? (
        <EmptyResult schedule={schedule} />
      ) : (
        <div className="result-layout">
          <article className="result-document" aria-label="구조화된 실행 결과">
            {isRunning ? (
              <div className="running-banner" role="status">
                <LoaderCircle className="spin" size={17} aria-hidden="true" />
                현재 Prompt v{automation.promptVersion}와 Memory v{automation.memoryVersion}로 새 결과를 생성하고 있습니다.
              </div>
            ) : null}

            {run?.status === "failed" ? (
              <div className="run-failure-banner" role="alert">
                <CircleAlert size={17} aria-hidden="true" />
                <div>
                  <strong>최근 실행이 실패했습니다.</strong>
                  <span>{run.errorCode ?? "RUN_FAILED"} · {run.errorMessage ?? "실행 원인을 확인한 뒤 다시 시도하세요."}</span>
                </div>
              </div>
            ) : null}

            <header className="result-hero">
              <span><Sparkles size={15} aria-hidden="true" /> 이번 실행의 결론</span>
              <h3>{result.headline}</h3>
              <p>{result.executiveSummary}</p>
            </header>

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
                    memoryItem={memoryItems.find((memory) => memory.subject === item.subject)}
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
                    memoryItem={memoryItems.find((memory) => memory.subject === item.subject)}
                    onProposeUpdate={onProposeUpdate}
                  />
                ))}
              </div>
            </section>

            <section className="result-section" aria-labelledby="actions-title">
              <div className="result-section-title">
                <CircleAlert size={17} aria-hidden="true" />
                <div><h3 id="actions-title">추천 행동</h3><span>지금 확인하거나 실행할 항목</span></div>
              </div>
              <div className="action-list">
                {result.actionItems.map((item, index) => (
                  <div className="action-row" key={item.id}>
                    <span>{index + 1}</span>
                    <div><strong>{item.title}</strong><p>{item.description}</p></div>
                    <small className={`priority-${item.priority}`}>{item.priority === "high" ? "높음" : item.priority === "medium" ? "보통" : "낮음"}</small>
                  </div>
                ))}
              </div>
            </section>

            {result.nextRunSuggestions.length ? (
              <section className="result-section" aria-labelledby="suggestions-title">
                <div className="result-section-title">
                  <Sparkles size={17} aria-hidden="true" />
                  <div><h3 id="suggestions-title">다음 실행 메모리 제안</h3><span>사용자 승인 전에는 적용되지 않습니다</span></div>
                </div>
                <div className="memory-suggestion-list">
                  {result.nextRunSuggestions.map((suggestion) => {
                    const sourceItem = [...result.changes, ...result.findings]
                      .find((item) => item.subject === suggestion.subject);
                    const proposalItem: ResultItem = sourceItem ?? {
                      id: suggestion.id,
                      subject: suggestion.subject,
                      title: suggestion.subject,
                      summary: suggestion.rationale,
                      tone: "neutral",
                      memoryStatus: memoryItems.find((item) => item.subject === suggestion.subject)?.status ?? "tracking",
                    };
                    return (
                      <div className="memory-suggestion-row" key={suggestion.id}>
                        <div>
                          <strong>{suggestion.subject} · {memoryStatusLabels[suggestion.recommendedStatus]}</strong>
                          <p>{suggestion.rationale}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onProposeUpdate(proposalItem, suggestion.recommendedStatus)}
                          data-testid={`memory-suggestion-${suggestion.id}`}
                        >
                          영향 미리보기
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
                    <strong>{source.title}</strong>
                    <time>{source.publishedAt}</time>
                  </div>
                ))}
              </div>
            </section>

            <details className="result-detail-disclosure">
              <summary>전체 상세 결과와 원본 보기 <ChevronRight size={15} aria-hidden="true" /></summary>
              <p>{result.detail}</p>
              <pre>{resultRun?.artifact?.rawOutput}</pre>
            </details>
          </article>

          {displayRaw && resultRun?.artifact?.rawOutput ? (
            <section className="result-raw-output" aria-label="실행 원본 결과">
              <h4>원본 결과</h4>
              <pre>{resultRun.artifact.rawOutput}</pre>
            </section>
          ) : null}

          <aside className="result-context" aria-label="다음 실행 컨텍스트">
            {pendingUpdate ? (
              <PendingUpdatePanel
                update={pendingUpdate}
                isSaving={isSavingMemory}
                onNoteChange={onPendingNoteChange}
                onApply={onApplyPendingUpdate}
                onCancel={onCancelPendingUpdate}
              />
            ) : (
              <div className="context-guidance">
                <Sparkles size={17} aria-hidden="true" />
                <div>
                  <strong>결과가 다음 실행을 바꿉니다</strong>
                  <p>결과 항목의 상태를 선택하면 다음 프롬프트에 미칠 영향을 먼저 보여드립니다.</p>
                </div>
              </div>
            )}
            <MemoryContext
              automation={automation}
              memoryItems={memoryItems}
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
