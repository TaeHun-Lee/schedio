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
import { artifactIdForRun } from "@/lib/occurrenceShell";
import { evidencePublicationMetadataLabel } from "@/lib/evidencePublicationMetadata";
import type {
  ArtifactEvidenceItem,
  Automation,
  ExecutionRun,
  MemoryEvent,
  MemoryRecord,
  MemorySnapshot,
  MemoryStatus,
  MemoryMutationProposal,
  PendingMemoryUpdate,
  PromptVersion,
  RunArtifactPayload,
  RunEvidencePayload,
  ResultItem,
  StructuredResultView,
  RunStatus,
} from "@/types/automation";
import type { ReportValidationSummary } from "@/types/platform";
import type { ScheduleItem } from "@/types/schedule";
import { AccessibleActionSheet } from "./AccessibleActionSheet";
import { ReportDataRenderer } from "./ReportDataRenderer";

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

export function runProviderPresentation(
  provider: ExecutionRun["provider"] | undefined,
  model: string | undefined,
) {
  if (provider === "codex_cli") return `Codex CLI · ${model ?? "모델 미상"}`;
  if (provider === "openai") return model ?? "OpenAI";
  if (provider === "simulator") return "명시적 시뮬레이터";
  return model ?? "모델 미상";
}

export function citationValidationPresentation(summary: ReportValidationSummary) {
  if (summary.citationState === "not_applicable") {
    return { title: "검증할 claim 없음", detail: "claim 없음" };
  }
  if (summary.citationState === "legacy_numeric") {
    return {
      title: summary.citationCoverage === null
        ? "과거 인용 수치 확인 불가"
        : `과거 인용 수치 ${Math.round(summary.citationCoverage * 100)}%`,
      detail: "claim 수 미보존 · 과거 수치",
    };
  }
  return {
    title: `인용 커버리지 ${Math.round((summary.citationCoverage ?? 0) * 100)}%`,
    detail: `${summary.citedClaimCount}/${summary.claimCount} claims`,
  };
}

export function EvidenceSnapshotPanel({
  runId,
  evidenceItems,
}: {
  runId: string;
  evidenceItems: ArtifactEvidenceItem[];
}) {
  return (
    <section className="result-section evidence-snapshot-section" aria-labelledby={`evidence-snapshot-title-${runId}`} data-testid="artifact-evidence">
      <div className="result-section-title">
        <FileText size={17} aria-hidden="true" />
        <div><h3 id={`evidence-snapshot-title-${runId}`}>Evidence snapshot</h3><span>{evidenceItems.length}개 고정 항목</span></div>
      </div>
      <div className="artifact-evidence-list">
        {evidenceItems.map((item) => (
          <article className="artifact-evidence-item" key={item.evidenceId}>
            <header>
              <strong>{item.title}</strong>
              <span className={`evidence-state evidence-${item.fetchStatus}`}>{item.fetchStatus}</span>
              <span className={`evidence-state evidence-${item.freshness}`}>{item.freshness}</span>
            </header>
            <p>{evidencePublicationMetadataLabel(item.sourceType, item.publisher, "publisher")} · {item.source ?? "source 정보 없음"}</p>
            <small>{item.evidenceId}</small>
            <small>requirement {item.requirementId ?? "unassigned"} · trust {item.trustTier}</small>
            <small>published {evidencePublicationMetadataLabel(item.sourceType, item.publishedAt, "publishedAt")} · captured {item.capturedAt ?? "unknown"}</small>
            {item.errorCode ? <small>error {item.errorCode}</small> : null}
          </article>
        ))}
        {!evidenceItems.length ? <p>고정 EvidenceSnapshot에 항목이 없습니다.</p> : null}
      </div>
    </section>
  );
}

export function RunEvidencePanel({ evidence }: { evidence: RunEvidencePayload }) {
  const policy = evidence.lineage.qualityPolicyRef;
  return (
    <div className="run-evidence-detail" data-testid="run-evidence">
      <section className="artifact-provenance" aria-labelledby={`run-evidence-lineage-${evidence.runId}`}>
        <header>
          <div>
            <h3 id={`run-evidence-lineage-${evidence.runId}`}>고정 Evidence lineage</h3>
            <span>{evidence.verification === "verified" ? "exact lineage 검증됨" : evidence.verification}</span>
          </div>
          <span className={`evidence-state evidence-${evidence.qualityDecision.outcome}`}>
            {evidence.qualityDecision.outcome}
          </span>
        </header>
        <dl>
          <div><dt>EvidenceSnapshot</dt><dd>{evidence.lineage.evidenceSnapshot.id}<small>{evidence.lineage.evidenceSnapshot.capturedAt}</small></dd></div>
          <div><dt>Checkpoint</dt><dd>{evidence.lineage.checkpointId}</dd></div>
          <div><dt>RunIntent</dt><dd>{evidence.lineage.runIntentId ?? "not applicable"}</dd></div>
          <div><dt>DomainDefinition</dt><dd>v{evidence.lineage.domainDefinition.version}<small>{evidence.lineage.domainDefinition.id}</small></dd></div>
          <div><dt>Domain Pack</dt><dd>{evidence.lineage.packRef.id}@{evidence.lineage.packRef.version}<small>{evidence.lineage.packRef.implementationDigest}</small></dd></div>
          <div><dt>Quality policy</dt><dd>{policy.policyVersion}<small>{policy.policyDigest} · {policy.evaluatorVersion}</small></dd></div>
        </dl>
      </section>

      <section className="result-section evidence-requirement-section" aria-labelledby={`evidence-requirements-${evidence.runId}`} data-testid="evidence-requirements">
        <div className="result-section-title">
          <CircleAlert size={17} aria-hidden="true" />
          <div>
            <h3 id={`evidence-requirements-${evidence.runId}`}>Evidence requirements</h3>
            <span>{evidence.coverage.satisfied}/{evidence.coverage.required} required satisfied</span>
          </div>
        </div>
        <div className="artifact-evidence-list">
          {evidence.requirements.map((requirement) => (
            <article className="artifact-evidence-item" key={requirement.id}>
              <header>
                <strong>{requirement.title}</strong>
                <span className={`evidence-state evidence-${requirement.outcome}`}>{requirement.outcome}</span>
              </header>
              <p>{requirement.required ? "required" : "optional"} · trust {requirement.expectedTrustTier} · max age {requirement.maxAgeMinutes ?? "not set"}</p>
              <small>{requirement.id}</small>
              <small>{requirement.expectedAdapterRef.adapterId}@{requirement.expectedAdapterRef.version}</small>
              <small>{requirement.states.length ? requirement.states.join(" · ") : "no quality violations"}</small>
              {requirement.violations.map((violation) => (
                <small key={`${requirement.id}-${violation.code}`}>{violation.code} · {violation.action}</small>
              ))}
            </article>
          ))}
          {!evidence.requirements.length ? <p>이 실행에 고정된 Evidence requirement가 없습니다.</p> : null}
        </div>
      </section>

      <EvidenceSnapshotPanel runId={evidence.runId} evidenceItems={evidence.evidenceItems} />
    </div>
  );
}

const ARTIFACT_CONTEXT_ITEM_LIMIT = 6;
const ARTIFACT_CONTEXT_KEY_LIMIT = 80;
const ARTIFACT_CONTEXT_VALUE_LIMIT = 160;

function truncateProvenanceText(value: string, limit: number) {
  return value.length <= limit ? value : `${value.slice(0, limit - 1)}…`;
}

export function boundedArtifactContext(
  contextVariables: RunArtifactPayload["provenance"]["trigger"]["contextVariables"],
) {
  const entries = Object.entries(contextVariables).sort(([left], [right]) => left.localeCompare(right));
  return {
    items: entries.slice(0, ARTIFACT_CONTEXT_ITEM_LIMIT).map(([key, value]) => ({
      key,
      label: truncateProvenanceText(key, ARTIFACT_CONTEXT_KEY_LIMIT),
      value: truncateProvenanceText(JSON.stringify(value), ARTIFACT_CONTEXT_VALUE_LIMIT),
    })),
    omittedCount: Math.max(0, entries.length - ARTIFACT_CONTEXT_ITEM_LIMIT),
  };
}

export function ArtifactProvenancePanel({ artifact }: { artifact: RunArtifactPayload }) {
  const triggerContext = boundedArtifactContext(artifact.provenance.trigger.contextVariables);
  const publication = artifact.provenance.publication;
  const compiler = artifact.provenance.compiler;
  const derivation = compiler.derivation;
  return (
    <section className="artifact-provenance" aria-labelledby={`artifact-provenance-title-${artifact.runId}`} data-testid="artifact-provenance">
      <header>
        <div>
          <h3 id={`artifact-provenance-title-${artifact.runId}`}>실행 provenance</h3>
          <span>{artifact.compatibility.mode === "current_verified" ? "고정 lineage 검증됨" : "과거 형식 · 검증되지 않은 metadata"}</span>
        </div>
      </header>
      <p>{artifact.compatibility.message}</p>
      <dl>
        <div><dt>데이터 시각</dt><dd>{artifact.provenance.dataCapturedAt ?? "과거 정보 없음"}</dd></div>
        <div><dt>트리거</dt><dd>{artifact.provenance.trigger.label}<small>{artifact.provenance.trigger.versionId ?? "version 없음"}</small></dd></div>
        <div><dt>트리거 예정 시각</dt><dd>{artifact.provenance.trigger.scheduledFor ?? "해당 없음"}</dd></div>
        <div>
          <dt>트리거 컨텍스트</dt>
          <dd>
            {triggerContext.items.length
              ? triggerContext.items.map((item) => <small key={item.key}>{item.label}: {item.value}</small>)
              : "없음"}
            {triggerContext.omittedCount ? <small>외 {triggerContext.omittedCount}개 항목</small> : null}
          </dd>
        </div>
        <div><dt>Prompt</dt><dd>v{artifact.provenance.prompt.version}<small>{artifact.provenance.prompt.id ?? "ID 없음"}</small></dd></div>
        <div><dt>Memory</dt><dd>v{artifact.provenance.memory.version}<small>{artifact.provenance.memory.snapshotId ?? "snapshot 없음"}</small></dd></div>
        <div><dt>Evidence</dt><dd>{artifact.provenance.evidence.snapshotId ?? "snapshot 없음"}<small>{artifact.provenance.evidence.capturedAt ?? "capturedAt 없음"}</small></dd></div>
        <div><dt>Domain</dt><dd>{artifact.provenance.domain.name ?? "과거 domain 정보 없음"} · v{artifact.provenance.domain.definitionVersion}<small>{artifact.provenance.domain.definitionVersionId ?? "definition ID 없음"}</small></dd></div>
        <div><dt>Pack</dt><dd>{artifact.provenance.domain.packRef ? `${artifact.provenance.domain.packRef.id}@${artifact.provenance.domain.packRef.version}` : "과거 Pack 정보 없음"}<small>{artifact.provenance.domain.packRef?.implementationDigest ?? "digest 없음"}</small></dd></div>
        <div><dt>Report Schema</dt><dd>{artifact.provenance.reportSchema.domainDefinitionVersionId ?? "과거 schema lineage 없음"}</dd></div>
        <div><dt>Publication pipeline</dt><dd>{publication.pipelineIdentity ?? "과거 pipeline 정보 없음"}</dd></div>
        <div><dt>Publication policy</dt><dd>{publication.policyRef?.policyVersion ?? "과거 policy 정보 없음"}<small>{publication.policyRef ? `${publication.policyRef.policyDigest} · ${publication.policyRef.evaluatorVersion}` : "policy ref 없음"}</small></dd></div>
        <div><dt>Publication decision</dt><dd>{publication.decision?.outcome ?? "과거 decision 정보 없음"}<small>artifact {artifact.normalizationStatus} · violations {publication.decision?.violations.length ?? 0}</small></dd></div>
        <div><dt>Prompt compiler</dt><dd>{compiler.version ?? "과거 compiler 정보 없음"}<small>trigger {compiler.triggerVersion ?? "해당 없음"} · {compiler.inputContractVersion ?? "contract 없음"}</small></dd></div>
        <div>
          <dt>Compiler fingerprints</dt>
          <dd>
            <small>base {compiler.baseInputFingerprint ? truncateProvenanceText(compiler.baseInputFingerprint, 72) : "없음"}</small>
            <small>resolved {compiler.resolvedInputFingerprint ? truncateProvenanceText(compiler.resolvedInputFingerprint, 72) : "없음"}</small>
            <small>derivation {compiler.derivationFingerprint ? truncateProvenanceText(compiler.derivationFingerprint, 72) : "없음"}</small>
          </dd>
        </div>
        <div>
          <dt>Compiler derivation</dt>
          <dd>{derivation?.contractVersion ?? "과거 derivation 정보 없음"}<small>{derivation ? truncateProvenanceText(JSON.stringify({
            triggerDefinitionId: derivation.triggerDefinitionId,
            triggerVersionId: derivation.triggerVersionId,
            scheduledFor: derivation.scheduledFor,
            promptVersionId: derivation.promptVersionId,
            memorySnapshotId: derivation.memorySnapshotId,
            evidenceSnapshotId: derivation.evidenceSnapshotId,
            previousResultArtifactId: derivation.previousResultArtifactId,
          }), 320) : "exact identity 없음"}</small></dd>
        </div>
        <div><dt>Checkpoint</dt><dd>{artifact.provenance.checkpointId ?? "과거 checkpoint 정보 없음"}</dd></div>
      </dl>
      {artifact.provenance.unavailable.length ? <small>Unavailable: {artifact.provenance.unavailable.join(", ")}</small> : null}
    </section>
  );
}

export function DataInsufficientArtifactPanel({
  result,
  runId,
  artifactLoadState,
  artifactDetail,
}: {
  result: StructuredResultView;
  runId?: string;
  artifactLoadState: ExactDomainDataState;
  artifactDetail?: RunArtifactPayload;
}) {
  return (
    <>
      <article className="result-document data-insufficient-artifact" aria-label="Data-insufficient artifact">
        <header className="result-hero">
          <span>Evidence quality decision</span>
          <h3>{result.headline}</h3>
          <p>{result.executiveSummary}</p>
        </header>
        <p>{result.detail}</p>
      </article>
      {artifactDetail ? <ArtifactProvenancePanel artifact={artifactDetail} /> : null}
      <ExactDomainDataPanel
        runId={runId}
        state={artifactLoadState}
        artifact={artifactDetail}
      />
      {artifactDetail ? (
        <EvidenceSnapshotPanel runId={artifactDetail.runId} evidenceItems={artifactDetail.evidenceItems} />
      ) : null}
    </>
  );
}

export type ExactDomainDataState =
  | "unavailable"
  | "loading"
  | "ready"
  | "not_found"
  | "integrity_error"
  | "error";

type ExactDomainDataArtifact = Pick<
  RunArtifactPayload,
  "runId" | "structuredResult" | "reportSchema" | "compatibility"
>;

export function ExactDomainDataPanel({
  runId,
  state,
  artifact,
}: {
  runId?: string;
  state: ExactDomainDataState;
  artifact?: ExactDomainDataArtifact;
}) {
  if (state === "ready") {
    if (!runId || !artifact || artifact.runId !== runId) {
      return (
        <div className="report-data-state" role="alert" data-testid="domain-data-integrity-error">
          정확한 실행과 리포트 artifact의 연결을 검증하지 못했습니다. 다른 실행의 domainData를 표시하지 않습니다.
        </div>
      );
    }
    if (
      artifact.compatibility.mode === "current_verified"
      && artifact.structuredResult.envelopeVersion !== "2.0"
    ) {
      return (
        <div className="report-data-state" role="alert" data-testid="domain-data-integrity-error">
          현재 리포트 envelope의 무결성을 검증하지 못했습니다. domainData를 표시하지 않습니다.
        </div>
      );
    }
    return (
      <ReportDataRenderer
        data={artifact.structuredResult.domainData}
        schema={artifact.reportSchema}
        compatibilityMode={artifact.compatibility.mode}
      />
    );
  }

  const states: Record<Exclude<ExactDomainDataState, "ready">, {
    role: "status" | "alert";
    testId: string;
    message: string;
  }> = {
    unavailable: {
      role: "status",
      testId: "domain-data-unavailable",
      message: "이 실행에는 표시할 정확한 리포트 artifact가 없습니다.",
    },
    loading: {
      role: "status",
      testId: "domain-data-loading",
      message: "정확한 리포트 데이터와 고정 Schema를 함께 불러오는 중입니다.",
    },
    not_found: {
      role: "alert",
      testId: "domain-data-not-found",
      message: "이 실행의 정확한 리포트 artifact가 없습니다. 다른 결과로 대체하지 않습니다.",
    },
    integrity_error: {
      role: "alert",
      testId: "domain-data-integrity-error",
      message: "리포트 데이터의 고정 계보를 검증하지 못했습니다. domainData를 표시하지 않습니다.",
    },
    error: {
      role: "alert",
      testId: "domain-data-error",
      message: "정확한 리포트 데이터를 불러오지 못했습니다. 다른 결과로 대체하지 않습니다.",
    },
  };
  const view = states[state];
  return <div className="report-data-state" role={view.role} data-testid={view.testId}>{view.message}</div>;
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
    <AccessibleActionSheet
      title={`메모리 변경 미리보기 · ${update.subject}`}
      description="서버 미리보기 전에는 메모리나 다음 실행 입력을 변경하지 않습니다."
      onClose={onCancel}
      testId="memory-update-preview"
      footer={(
        <>
          <button className="secondary-button" type="button" onClick={onCancel} disabled={isSaving}>취소</button>
          <button className="primary-button" type="button" onClick={onApply} disabled={isSaving} data-testid="preview-memory-update">
            {isSaving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
            {isSaving ? "검증 중" : "서버 미리보기"}
          </button>
        </>
      )}
    >
    <div className="memory-update-preview-content">
      <div className="memory-update-kicker">
        <Sparkles size={15} aria-hidden="true" />
        피드백 변경 작성
      </div>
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
    </div>
    </AccessibleActionSheet>
  );
}

function ServerProposalPanel({
  proposal,
  isSaving,
  onClose,
  onApprove,
  onReject,
}: {
  proposal: MemoryMutationProposal;
  isSaving: boolean;
  onClose: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <AccessibleActionSheet
      title="서버 변경 미리보기"
      description={`Memory v${proposal.expectedMemoryVersion} 기준 · ${proposal.status}`}
      onClose={onClose}
      testId="server-proposal-preview"
      footer={(
        <>
          <button className="secondary-button" type="button" onClick={onReject} disabled={isSaving} data-testid="reject-server-proposal">거절</button>
          <button className="primary-button" type="button" onClick={onApprove} disabled={isSaving || proposal.status !== "pending"} data-testid="approve-server-proposal">
            {isSaving ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
            승인하고 적용
          </button>
        </>
      )}
    >
    <div className="memory-update-preview-content">
      <div className="memory-update-kicker"><Sparkles size={15} aria-hidden="true" /> 서버 검증 완료</div>
      <h3>{proposal.preview.summary}</h3>
      {proposal.preview.humanChanges?.length ? (
        <div className="memory-human-changes" data-testid="result-human-changes">
          <h4>사람이 확인할 변경</h4>
          <ul>{proposal.preview.humanChanges.map((change, index) => (
            <li key={`${change.recordId}-${change.path}-${index}`}>
              <strong>{change.recordLabel} · {change.fieldLabel}</strong>
              <span>{change.before === undefined ? "없음" : typeof change.before === "object" ? JSON.stringify(change.before) : String(change.before)} → {change.after === undefined ? "없음" : typeof change.after === "object" ? JSON.stringify(change.after) : String(change.after)}</span>
            </li>
          ))}</ul>
        </div>
      ) : null}
      {proposal.preview.applicationBoundary ? <p className="memory-application-boundary">{proposal.preview.applicationBoundary}</p> : null}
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
    </div>
    </AccessibleActionSheet>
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
                  {run.provider ? ` · ${runProviderPresentation(run.provider, run.model)}` : ""}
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
  artifactDetail?: RunArtifactPayload;
  isArtifactLoading?: boolean;
  artifactLoadState?: ExactDomainDataState;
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
  onClosePendingProposal: () => void;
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
  artifactDetail,
  isArtifactLoading,
  artifactLoadState = artifactDetail ? "ready" : "unavailable",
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
  onClosePendingProposal,
  onCancelPendingUpdate,
  onRestoreMemory,
  rawOutput,
  isRawLoading,
  onLoadRaw,
}: ResultWorkspaceProps) {
  const visibleStatus: RunStatus = isRunning ? "running" : run?.status ?? "queued";
  const qualityDecision = run?.evidenceQualityDecision;
  const dataInsufficient = qualityDecision?.outcome === "data_insufficient";
  const resultRun = artifactIdForRun(run) ? run : undefined;
  const result = artifactDetail?.structuredResult ?? resultRun?.artifact?.structuredResult;
  const validationSummary = artifactDetail?.validationSummary ?? resultRun?.artifact?.validationSummary;
  const citationPresentation = validationSummary
    ? citationValidationPresentation(validationSummary)
    : undefined;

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
              : automation.nextRunAt
                ? new Date(automation.nextRunAt).toLocaleString("ko-KR", {
                    timeZone: automation.timezone,
                  })
                : "다음 실행 없음"}
          </span>
          <span>
            <Bot size={14} aria-hidden="true" />
            {runProviderPresentation(run?.provider, run?.model ?? automation.model)}
          </span>
          <span>Prompt v{run?.promptVersion ?? automation.promptVersion}</span>
          <span>Memory v{run?.memoryVersion ?? automation.memoryVersion}</span>
          <span>{formatDuration(run?.durationMs)}</span>
        </div>
      ) : null}

      {qualityDecision && qualityDecision.outcome !== "pass" ? (
        <section
          className={`evidence-quality-banner evidence-quality-${qualityDecision.outcome}`}
          role={qualityDecision.outcome === "fail" ? "alert" : "status"}
          aria-label="Evidence quality decision"
          data-testid="evidence-quality-banner"
        >
          <CircleAlert size={18} aria-hidden="true" />
          <div>
            <strong>{qualityDecision.outcome === "fail"
              ? "Evidence quality gate failed"
              : "Evidence data is insufficient"}</strong>
            <span>{qualityDecision.violations.map((item) => `${item.code} (${item.requirementId})`).join(" · ")}</span>
            <small>
              Policy {qualityDecision.policyRef.policyVersion} · {qualityDecision.policyRef.policyDigest.slice(0, 19)}… · {qualityDecision.policyRef.evaluatorVersion}
            </small>
          </div>
        </section>
      ) : null}

      {isArtifactLoading ? (
        <div className="artifact-loading" role="status">
          <LoaderCircle className="spin" size={16} aria-hidden="true" />
          선택한 실행의 불변 artifact를 불러오는 중입니다.
        </div>
      ) : null}

      {dataInsufficient && result ? (
        <DataInsufficientArtifactPanel
          result={result}
          runId={resultRun?.id}
          artifactLoadState={artifactLoadState}
          artifactDetail={artifactDetail}
        />
      ) : qualityDecision?.outcome === "fail" ? null : !automation || !result ? (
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

            {validationSummary ? (
              <section className="result-validation" aria-label="결과 신뢰성 검증">
                <div><strong>{validationSummary.schemaValid ? "Schema 통과" : "Schema 검토 필요"}</strong><span>Validator {validationSummary.validatorVersion}</span></div>
                <div>
                  <strong>{citationPresentation?.title}</strong>
                  <span>{citationPresentation?.detail}</span>
                </div>
                <div><strong>누락 근거 {validationSummary.missingEvidenceIds.length}개</strong><span>오래된 근거 {validationSummary.staleEvidenceIds.length}개</span></div>
                {validationSummary.warnings.length ? <ul>{validationSummary.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul> : null}
              </section>
            ) : null}

            {artifactDetail ? <ArtifactProvenancePanel artifact={artifactDetail} /> : null}

            <ExactDomainDataPanel
              runId={resultRun?.id}
              state={artifactLoadState}
              artifact={artifactDetail}
            />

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
                    <span>{evidencePublicationMetadataLabel(source.verification === "verified" ? source.sourceType : "legacy", source.publisher, "publisher")}</span>
                    {source.url ? (
                      <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                    ) : <strong>{source.title}</strong>}
                    <time>{evidencePublicationMetadataLabel(source.verification === "verified" ? source.sourceType : "legacy", source.publishedAt, "publishedAt")}</time>
                    <small>{source.verification === "verified" ? `Evidence ${source.evidenceId}` : "과거 source · 미검증"}</small>
                  </div>
                ))}
              </div>
            </section>

            {artifactDetail ? (
              <EvidenceSnapshotPanel runId={artifactDetail.runId} evidenceItems={artifactDetail.evidenceItems} />
            ) : null}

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
                onClose={onClosePendingProposal}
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
