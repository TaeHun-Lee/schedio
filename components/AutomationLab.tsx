"use client";

import { FlaskConical, LoaderCircle, Play, RadioTower, Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ClientApiError, schedioApi } from "@/lib/client/schedioApi";
import { projectScheduleTimeline } from "@/lib/occurrenceShell";
import { formatLocalRunAt } from "@/lib/schedule";
import { CalendarProviderSelect } from "./CalendarProviderSelect";
import type { AutomationWorkspacePayload } from "@/types/automation";
import type { CalendarProviderDescriptor } from "@/types/domain";
import type {
  DeliveryAttempt,
  DeliveryTarget,
  EvaluationFixture,
  EvaluationRun,
  EvaluationSuite,
  ScheduleTriggerCreateDraft,
  ScheduleTriggerMutationPreview,
  TriggerDefinition,
  UpdateTriggerInput,
} from "@/types/platform";
import type { JsonValue } from "@/types/domain";

const scheduleWeekdayOptions = [
  [1, "월"],
  [2, "화"],
  [3, "수"],
  [4, "목"],
  [5, "금"],
  [6, "토"],
  [0, "일"],
] as const;

function weekdaysFromForm(data: FormData, scheduleKind: "daily" | "weekdays" | "weekly" | "monthly_last_day") {
  if (scheduleKind === "weekdays") return [1, 2, 3, 4, 5];
  if (scheduleKind !== "weekly") return [];
  return data.getAll("weekdays")
    .map(Number)
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
}

function scheduleValuesFromForm(data: FormData) {
  const scheduleKind = String(data.get("scheduleKind")) as "daily" | "weekdays" | "weekly" | "monthly_last_day";
  return {
    label: String(data.get("label")),
    scheduleKind,
    weekdays: weekdaysFromForm(data, scheduleKind),
    time: String(data.get("time")),
    timezone: String(data.get("timezone")),
    holidayPolicy: String(data.get("holidayPolicy")) as "run" | "skip",
    holidays: String(data.get("holidays") ?? "").split(",").map((value) => value.trim()).filter(Boolean),
    missedRunPolicy: String(data.get("missedRunPolicy")) as "skip" | "run_once" | "catch_up",
    contextVariables: JSON.parse(String(data.get("contextVariables") || "{}")) as Record<string, JsonValue>,
    calendarRef: String(data.get("calendarRef") ?? "").trim(),
  };
}

function previewedRunLabel(nextRunAt: string | null, timezone: string) {
  return nextRunAt ? `${formatLocalRunAt(nextRunAt, timezone)} · ${timezone}` : `다음 실행 없음 · ${timezone}`;
}

export function ScheduleChangePreview({ preview }: { preview: ScheduleTriggerMutationPreview }) {
  return (
    <section className="schedule-change-preview" role="status" aria-label="저장 전 일정 변경 미리보기">
      <header><strong>저장 전 미리보기</strong><span>아직 저장되지 않음</span></header>
      {preview.before ? (
        <p>이전: {preview.before.enabled ? "활성" : "비활성"} · {previewedRunLabel(preview.before.nextRunAt, preview.before.timezone)} · v{preview.before.version}/r{preview.before.revision}</p>
      ) : <p>이전: 새 일정</p>}
      <p>이후: {preview.after.enabled ? "활성" : "비활성"} · {previewedRunLabel(preview.after.nextRunAt, preview.after.timezone)} · v{preview.after.version}/r{preview.after.revision}</p>
      <ul>{preview.changeSummary.map((change) => <li key={change}>{change}</li>)}</ul>
      {!preview.hasChanges ? <p className="schedule-preview-no-change">설정 변경이 없어 새 버전을 저장하지 않습니다.</p> : null}
    </section>
  );
}

export function AutomationLab({
  workspace,
  onRefresh,
  onMessage,
  section = "advanced",
}: {
  workspace: AutomationWorkspacePayload;
  onRefresh: () => Promise<void>;
  onMessage: (message: string, tone?: "success" | "error") => void;
  section?: "schedules" | "advanced";
}) {
  const [triggers, setTriggers] = useState<TriggerDefinition[]>([]);
  const [calendarProviders, setCalendarProviders] = useState<CalendarProviderDescriptor[]>([]);
  const [targets, setTargets] = useState<DeliveryTarget[]>([]);
  const [attempts, setAttempts] = useState<DeliveryAttempt[]>([]);
  const [suites, setSuites] = useState<EvaluationSuite[]>([]);
  const [evaluationRuns, setEvaluationRuns] = useState<EvaluationRun[]>([]);
  const [busy, setBusy] = useState("");
  const [comparison, setComparison] = useState<Record<string, unknown>>();
  const [schedulePreviews, setSchedulePreviews] = useState<Partial<Record<string, ScheduleTriggerMutationPreview>>>({});
  const schedulePreviewSequences = useRef<Record<string, number>>({});
  const automationId = workspace.automation.id;

  const load = useCallback(async () => {
    try {
      if (section === "schedules") {
        const [triggerPayload, calendarPayload] = await Promise.all([
          schedioApi.triggers(automationId),
          schedioApi.calendarProviders(),
        ]);
        setTriggers(triggerPayload.items);
        setCalendarProviders(calendarPayload.calendarProviders);
        return;
      }
      const [triggerPayload, deliveryPayload, evaluationPayload] = await Promise.all([
        schedioApi.triggers(automationId),
        schedioApi.deliveries(automationId),
        schedioApi.evaluations(automationId),
      ]);
      setTriggers(triggerPayload.items);
      setTargets(deliveryPayload.targets);
      setAttempts(deliveryPayload.attempts);
      setSuites(evaluationPayload.suites);
      setEvaluationRuns(evaluationPayload.runs);
    } catch (error) {
      onMessage(error instanceof Error ? error.message : "Automation Lab을 불러오지 못했습니다.", "error");
    }
  }, [automationId, onMessage, section]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  async function recoverScheduleSave(key: string, error: unknown) {
    if (!(error instanceof ClientApiError)
      || !["PREVIEW_STALE", "VERSION_CONFLICT"].includes(error.code)) {
      return false;
    }
    invalidateSchedulePreview(key);
    await Promise.allSettled([load(), onRefresh()]);
    onMessage(
      error.code === "PREVIEW_STALE"
        ? "다음 실행 시각이 달라져 미리보기를 폐기했습니다. 최신 상태에서 다시 미리 보세요."
        : "다른 변경과 충돌해 미리보기를 폐기했습니다. 최신 상태에서 다시 미리 보세요.",
      "error",
    );
    return true;
  }

  async function createTrigger(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const triggerType = String(data.get("triggerType")) as "event" | "webhook";
    setBusy("trigger");
    try {
      await schedioApi.createTrigger(automationId, {
        triggerType,
        name: String(data.get("name")),
        missedRunPolicy: String(data.get("missedRunPolicy")) as "skip" | "run_once" | "catch_up",
        eventName: triggerType === "event" ? String(data.get("endpoint")) : undefined,
        webhookSecret: triggerType === "webhook" ? String(data.get("endpoint")) : undefined,
      });
      event.currentTarget.reset();
      await load();
      onMessage("Trigger를 등록했습니다.");
    } catch (error) { onMessage(error instanceof Error ? error.message : "Trigger 등록에 실패했습니다.", "error"); }
    finally { setBusy(""); }
  }

  async function createScheduleTrigger(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const requestSequence = (schedulePreviewSequences.current.create ?? 0) + 1;
    schedulePreviewSequences.current.create = requestSequence;
    setBusy("schedule-trigger-preview");
    try {
      const values = scheduleValuesFromForm(new FormData(form));
      const draft: ScheduleTriggerCreateDraft = {
        triggerType: "schedule",
        ...values,
        calendarRef: values.calendarRef || undefined,
        changeReason: "일정 화면에서 생성",
      };
      const preview = await schedioApi.previewScheduleTrigger(automationId, { operation: "create", draft });
      if (schedulePreviewSequences.current.create !== requestSequence) return;
      setSchedulePreviews((current) => ({ ...current, create: preview }));
    } catch (error) {
      if (schedulePreviewSequences.current.create !== requestSequence) return;
      setSchedulePreviews((current) => ({ ...current, create: undefined }));
      onMessage(error instanceof Error ? error.message : "일정 미리보기에 실패했습니다.", "error");
    }
    finally { setBusy(""); }
  }

  async function saveCreatedSchedule(form: HTMLFormElement) {
    const preview = schedulePreviews.create;
    if (!preview || preview.operation !== "create") return;
    if (!preview.normalizedDraft.previewGuard) {
      onMessage("서버 미리보기 확인 정보가 없습니다. 다시 미리 보세요.", "error");
      return;
    }
    setBusy("schedule-trigger-save");
    try {
      await schedioApi.createTrigger(automationId, preview.normalizedDraft);
      setSchedulePreviews((current) => ({ ...current, create: undefined }));
      form.reset();
      await Promise.allSettled([load(), onRefresh()]);
      onMessage("일정을 저장했습니다.");
    } catch (error) {
      if (!(await recoverScheduleSave("create", error))) {
        onMessage(error instanceof Error ? error.message : "일정 저장에 실패했습니다.", "error");
      }
    }
    finally { setBusy(""); }
  }

  async function updateScheduleTrigger(
    event: FormEvent<HTMLFormElement>,
    trigger: TriggerDefinition,
  ) {
    event.preventDefault();
    const form = event.currentTarget;
    const requestSequence = (schedulePreviewSequences.current[trigger.id] ?? 0) + 1;
    schedulePreviewSequences.current[trigger.id] = requestSequence;
    setBusy(`schedule-trigger-preview-${trigger.id}`);
    try {
      const values = scheduleValuesFromForm(new FormData(form));
      const draft: UpdateTriggerInput = {
        triggerId: trigger.id,
        expectedRevision: trigger.revision,
        ...values,
        enabled: new FormData(form).get("enabled") === "on",
        changeReason: String(new FormData(form).get("changeReason")),
      };
      const preview = await schedioApi.previewScheduleTrigger(automationId, { operation: "update", draft });
      if (schedulePreviewSequences.current[trigger.id] !== requestSequence) return;
      setSchedulePreviews((current) => ({ ...current, [trigger.id]: preview }));
    } catch (error) {
      if (schedulePreviewSequences.current[trigger.id] !== requestSequence) return;
      setSchedulePreviews((current) => ({ ...current, [trigger.id]: undefined }));
      onMessage(error instanceof Error ? error.message : "일정 변경 미리보기에 실패했습니다.", "error");
    }
    finally { setBusy(""); }
  }

  async function saveUpdatedSchedule(trigger: TriggerDefinition) {
    const preview = schedulePreviews[trigger.id];
    if (!preview || preview.operation !== "update") return;
    if (!preview.hasChanges) {
      onMessage("저장할 일정 설정 변경이 없습니다.", "error");
      return;
    }
    if (!preview.normalizedDraft.previewGuard) {
      onMessage("서버 미리보기 확인 정보가 없습니다. 다시 미리 보세요.", "error");
      return;
    }
    setBusy(`schedule-trigger-save-${trigger.id}`);
    try {
      await schedioApi.updateTrigger(automationId, preview.normalizedDraft);
      setSchedulePreviews((current) => ({ ...current, [trigger.id]: undefined }));
      await Promise.allSettled([load(), onRefresh()]);
      onMessage("새 일정 버전을 저장했습니다.");
    } catch (error) {
      if (!(await recoverScheduleSave(trigger.id, error))) {
        onMessage(error instanceof Error ? error.message : "일정을 변경하지 못했습니다.", "error");
      }
    }
    finally { setBusy(""); }
  }

  function invalidateSchedulePreview(key: string) {
    schedulePreviewSequences.current[key] = (schedulePreviewSequences.current[key] ?? 0) + 1;
    setSchedulePreviews((current) => current[key]
      ? { ...current, [key]: undefined }
      : current);
  }

  async function createDelivery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const channel = String(data.get("channel")) as DeliveryTarget["channel"];
    setBusy("delivery");
    try {
      await schedioApi.createDelivery(automationId, {
        channel,
        name: String(data.get("name")),
        url: channel === "webhook" ? String(data.get("destination")) : undefined,
        destination: channel !== "webhook" ? String(data.get("destination")) : undefined,
      });
      event.currentTarget.reset();
      await load();
      onMessage("Delivery target을 등록했습니다.");
    } catch (error) { onMessage(error instanceof Error ? error.message : "Delivery 등록에 실패했습니다.", "error"); }
    finally { setBusy(""); }
  }

  async function changeMissedRunPolicy(
    trigger: TriggerDefinition,
    missedRunPolicy: "skip" | "run_once" | "catch_up",
  ) {
    setBusy(`trigger-${trigger.id}`);
    try {
      await schedioApi.updateTrigger(automationId, {
        triggerId: trigger.id,
        expectedRevision: trigger.revision,
        missedRunPolicy,
      });
      await load();
      onMessage("Missed-run policy를 변경했습니다.");
    } catch (error) { onMessage(error instanceof Error ? error.message : "Trigger를 변경하지 못했습니다.", "error"); }
    finally { setBusy(""); }
  }

  async function replay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const runId = String(data.get("runId"));
    setBusy("replay");
    try {
      const overridesText = String(data.get("overrides") ?? "{}").trim() || "{}";
      const result = await schedioApi.replay(runId, {
        mode: String(data.get("mode")) as "same_evidence" | "refresh_evidence",
        name: String(data.get("name") ?? ""),
        variableOverrides: JSON.parse(overridesText) as Record<string, string>,
      });
      setComparison(result.comparison);
      await onRefresh();
      onMessage("Replay 시나리오를 완료했습니다.");
    } catch (error) { onMessage(error instanceof Error ? error.message : "Replay에 실패했습니다.", "error"); }
    finally { setBusy(""); }
  }

  async function createSuite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy("suite");
    try {
      const fixtures = JSON.parse(String(data.get("fixtures"))) as EvaluationFixture[];
      await schedioApi.createEvaluationSuite(automationId, { name: String(data.get("name")), fixtures });
      await load();
      onMessage("Golden evaluation suite를 저장했습니다.");
    } catch (error) { onMessage(error instanceof Error ? error.message : "Suite 저장에 실패했습니다.", "error"); }
    finally { setBusy(""); }
  }

  async function runSuite(suiteId: string) {
    setBusy(`eval-${suiteId}`);
    try {
      const result = await schedioApi.runEvaluationSuite(suiteId);
      await Promise.all([load(), onRefresh()]);
      onMessage(`평가 완료: 회귀 ${result.regressionCount}건`);
    } catch (error) { onMessage(error instanceof Error ? error.message : "평가 실행에 실패했습니다.", "error"); }
    finally { setBusy(""); }
  }

  return (
    <div className="automation-lab-grid">
      {section === "schedules" ? (
        <section className="lab-card lab-card-wide">
        <header><RadioTower aria-hidden="true" /><div><span>일정</span><h2>공유 메모리를 사용하는 실행 일정</h2></div></header>
        <p>변경 내용을 먼저 계산하고 확인한 뒤 같은 설정을 명시적으로 저장합니다.</p>
        <form
          onSubmit={createScheduleTrigger}
          onInput={() => invalidateSchedulePreview("create")}
          aria-label="새 일정 추가"
        >
          <div className="form-row">
            <input name="label" required placeholder="일정 이름" aria-label="새 일정 이름" />
            <input name="time" type="time" required defaultValue="09:00" aria-label="새 일정 실행 시간" />
          </div>
          <div className="form-row">
            <select name="scheduleKind" defaultValue="weekdays" aria-label="새 일정 반복 규칙"><option value="daily">매일</option><option value="weekdays">평일</option><option value="weekly">매주 지정 요일</option><option value="monthly_last_day">매월 말일</option></select>
            <select name="timezone" defaultValue="Asia/Seoul" aria-label="새 일정 시간대"><option value="Asia/Seoul">Asia/Seoul</option><option value="America/New_York">America/New_York</option><option value="Europe/London">Europe/London</option><option value="UTC">UTC</option></select>
          </div>
          <fieldset className="weekday-checkboxes">
            <legend>새 일정 주간 실행 요일</legend>
            {scheduleWeekdayOptions.map(([day, label]) => (
              <label key={day}><input type="checkbox" name="weekdays" value={day} defaultChecked={day === 1} /> {label}</label>
            ))}
          </fieldset>
          <div className="form-row">
            <select name="holidayPolicy" defaultValue="run" aria-label="새 일정 휴일 정책"><option value="run">휴일에도 실행</option><option value="skip">지정 휴일 제외</option></select>
            <select name="missedRunPolicy" defaultValue="run_once" aria-label="새 일정 누락 실행 정책"><option value="run_once">한 번 실행</option><option value="skip">건너뛰기</option><option value="catch_up">따라잡기</option></select>
          </div>
          <input name="holidays" placeholder="제외 날짜, 쉼표 구분" aria-label="새 일정 제외 날짜" />
          <CalendarProviderSelect providers={calendarProviders} ariaLabel="새 일정 calendar provider" />
          <textarea name="contextVariables" rows={2} defaultValue="{}" aria-label="새 일정 실행 변수 JSON" />
          {schedulePreviews.create ? <ScheduleChangePreview preview={schedulePreviews.create} /> : (
            <small data-testid="create-schedule-preview-required">저장하려면 먼저 변경 내용을 미리 보세요.</small>
          )}
          <div className="schedule-preview-actions">
            <button className="secondary-button" type="submit" disabled={Boolean(busy)}>변경 미리보기</button>
            <button
              className="primary-button"
              type="button"
              disabled={Boolean(busy) || !schedulePreviews.create}
              onClick={(event) => {
                if (event.currentTarget.form) void saveCreatedSchedule(event.currentTarget.form);
              }}
            >미리 본 일정 저장</button>
          </div>
        </form>
        <div className="schedule-timeline" role="list" aria-label="다음 실행 순 일정 타임라인">
          {projectScheduleTimeline(triggers).map((trigger) => {
            const timezone = trigger.config.timezone ?? "UTC";
            const preview = schedulePreviews[trigger.id];
            return (
            <div
              role="listitem"
              className="schedule-timeline-item"
              key={`${trigger.id}-${trigger.revision}`}
            >
              <form
                onSubmit={(event) => void updateScheduleTrigger(event, trigger)}
                onInput={() => invalidateSchedulePreview(trigger.id)}
                aria-label={`${trigger.name} 일정 편집`}
                data-testid={`schedule-timeline-item-${trigger.id}`}
              >
              <header className="schedule-timeline-heading">
                <div><strong>{trigger.name}</strong><small>{previewedRunLabel(trigger.nextRunAt ?? null, timezone)}</small></div>
                <span className={trigger.enabled ? "schedule-enabled" : "schedule-disabled"}>{trigger.enabled ? "활성" : "비활성"}</span>
              </header>
              <small>Schedule v{trigger.activeVersion?.version ?? "?"} · Trigger r{trigger.revision} · {trigger.config.scheduleKind}</small>
              <small className="schedule-context">context {JSON.stringify(trigger.config.contextVariables ?? {})}</small>
              <div className="form-row">
                <input name="label" required defaultValue={trigger.name} aria-label={`${trigger.name} 이름`} />
                <input name="time" type="time" required defaultValue={trigger.config.time} aria-label={`${trigger.name} 실행 시간`} />
              </div>
              <div className="form-row">
                <select name="scheduleKind" defaultValue={trigger.config.scheduleKind} aria-label={`${trigger.name} 반복 규칙`}><option value="daily">매일</option><option value="weekdays">평일</option><option value="weekly">매주 지정 요일</option><option value="monthly_last_day">매월 말일</option></select>
                <select name="timezone" defaultValue={trigger.config.timezone} aria-label={`${trigger.name} 시간대`}><option value="Asia/Seoul">Asia/Seoul</option><option value="America/New_York">America/New_York</option><option value="Europe/London">Europe/London</option><option value="UTC">UTC</option></select>
              </div>
              <fieldset className="weekday-checkboxes">
                <legend>{trigger.name} 주간 실행 요일</legend>
                {scheduleWeekdayOptions.map(([day, label]) => (
                  <label key={day}><input type="checkbox" name="weekdays" value={day} defaultChecked={trigger.config.weekdays?.includes(day)} /> {label}</label>
                ))}
              </fieldset>
              <div className="form-row">
                <select name="holidayPolicy" defaultValue={trigger.config.holidayPolicy} aria-label={`${trigger.name} 휴일 정책`}><option value="run">휴일에도 실행</option><option value="skip">지정 휴일 제외</option></select>
                <select name="missedRunPolicy" defaultValue={trigger.missedRunPolicy} aria-label={`${trigger.name} 누락 실행 정책`}><option value="run_once">한 번 실행</option><option value="skip">건너뛰기</option><option value="catch_up">따라잡기</option></select>
              </div>
              <input name="holidays" defaultValue={trigger.config.holidays?.join(", ")} placeholder="제외 날짜" aria-label={`${trigger.name} 제외 날짜`} />
              <CalendarProviderSelect
                providers={calendarProviders}
                defaultValue={trigger.config.calendarRef}
                ariaLabel={`${trigger.name} calendar provider`}
              />
              <textarea name="contextVariables" rows={2} defaultValue={JSON.stringify(trigger.config.contextVariables ?? {}, null, 2)} aria-label={`${trigger.name} 실행 변수 JSON`} />
              <input name="changeReason" required defaultValue="일정 설정 변경" aria-label={`${trigger.name} 변경 이유`} />
              <label><input name="enabled" type="checkbox" defaultChecked={trigger.enabled} /> 활성화</label>
              {preview ? <ScheduleChangePreview preview={preview} /> : (
                <small data-testid={`schedule-preview-required-${trigger.id}`}>편집하면 기존 미리보기는 폐기됩니다. 저장 전에 다시 미리 보세요.</small>
              )}
              <div className="schedule-preview-actions">
                <button className="secondary-button" type="submit" disabled={Boolean(busy)}>변경 미리보기</button>
                <button className="primary-button" type="button" disabled={Boolean(busy) || !preview?.hasChanges} onClick={() => void saveUpdatedSchedule(trigger)}>미리 본 새 버전 저장</button>
              </div>
              </form>
            </div>
          );})}
        </div>
        </section>
      ) : null}

      {section === "advanced" ? <>
        <section className="lab-card">
        <header><FlaskConical aria-hidden="true" /><div><span>Replay & Scenario Lab</span><h2>체크포인트 재현·비교</h2></div></header>
        <form onSubmit={replay}>
          <select name="runId" required aria-label="Replay 실행 선택">{workspace.runs.filter((run) => run.artifact).map((run) => <option key={run.id} value={run.id}>{new Date(run.createdAt).toLocaleString("ko-KR")} · {run.status}</option>)}</select>
          <select name="mode" defaultValue="same_evidence" aria-label="Replay 근거 모드"><option value="same_evidence">같은 근거</option><option value="refresh_evidence">근거 새로 수집</option></select>
          <input name="name" placeholder="시나리오 이름" aria-label="Replay 시나리오 이름" />
          <textarea name="overrides" rows={3} defaultValue="{}" aria-label="변수 override JSON" />
          <button className="primary-button" type="submit" disabled={Boolean(busy)}>{busy === "replay" ? <LoaderCircle className="spin" size={14} /> : <Play size={14} />} Replay</button>
        </form>
        {comparison ? <pre>{JSON.stringify(comparison, null, 2)}</pre> : null}
        </section>

        <section className="lab-card">
        <header><RadioTower aria-hidden="true" /><div><span>Triggers</span><h2>이벤트·서명 Webhook</h2></div></header>
        <form onSubmit={createTrigger}>
          <select name="triggerType" aria-label="외부 Trigger 종류"><option value="event">내부 이벤트</option><option value="webhook">서명 Webhook</option></select>
          <input name="name" required placeholder="Trigger 이름" aria-label="외부 Trigger 이름" />
          <input name="endpoint" required placeholder="이벤트 이름 또는 16자 이상 secret" aria-label="이벤트 이름 또는 Webhook secret" />
          <select name="missedRunPolicy" aria-label="외부 Trigger 누락 실행 정책"><option value="run_once">누락 시 한 번 실행</option><option value="skip">누락 건너뜀</option><option value="catch_up">누락분 따라잡기</option></select>
          <button className="secondary-button" type="submit" disabled={Boolean(busy)}>등록</button>
        </form>
        <div className="lab-list">{triggers.filter((trigger) => trigger.triggerType !== "schedule").map((trigger) => <p key={trigger.id}><strong>{trigger.name}</strong><small>{trigger.triggerType} · {trigger.id}</small><select aria-label={`${trigger.name} missed-run policy`} value={trigger.missedRunPolicy} disabled={Boolean(busy)} onChange={(event) => void changeMissedRunPolicy(trigger, event.target.value as "skip" | "run_once" | "catch_up")}><option value="run_once">누락 시 한 번 실행</option><option value="skip">누락 건너뜀</option><option value="catch_up">누락분 따라잡기</option></select></p>)}</div>
        </section>

        <section className="lab-card">
        <header><Send aria-hidden="true" /><div><span>Delivery</span><h2>리포트 전달 대상</h2></div></header>
        <form onSubmit={createDelivery}>
          <select name="channel" aria-label="Delivery channel"><option value="in_app">In-app</option><option value="webhook">HTTPS Webhook</option><option value="email">Email descriptor</option><option value="slack">Slack descriptor</option><option value="notion">Notion descriptor</option></select>
          <input name="name" required placeholder="대상 이름" aria-label="Delivery 대상 이름" />
          <input name="destination" placeholder="Webhook URL 또는 목적지" aria-label="Delivery 목적지" />
          <button className="secondary-button" type="submit" disabled={Boolean(busy)}>등록</button>
        </form>
        <div className="lab-list">{targets.map((target) => <p key={target.id}><strong>{target.name}</strong><small>{target.channel} · {target.enabled ? "활성" : "중지"}</small></p>)}</div>
        {attempts.slice(0, 5).map((attempt) => <small key={attempt.id}>{attempt.status} · run {attempt.runId}</small>)}
        </section>

        <section className="lab-card lab-card-wide">
        <header><FlaskConical aria-hidden="true" /><div><span>Evaluation Harness</span><h2>Golden fixture 회귀 평가</h2></div></header>
        <form onSubmit={createSuite}>
          <input name="name" required placeholder="Suite 이름" aria-label="Evaluation suite 이름" />
          <textarea name="fixtures" rows={7} aria-label="Evaluation fixture JSON" defaultValue={JSON.stringify([{ id: "baseline", name: "Baseline", variables: {}, expected: { schemaMustPass: true, minimumCitationCoverage: 0 } }], null, 2)} />
          <button className="secondary-button" type="submit" disabled={Boolean(busy)}>버전 저장</button>
        </form>
        <div className="lab-list">{suites.map((suite) => <p key={suite.id}><strong>{suite.name} v{suite.version}</strong><small>{suite.fixtures.length} fixtures</small><button type="button" onClick={() => void runSuite(suite.id)} disabled={Boolean(busy)}>평가 실행</button></p>)}</div>
        {evaluationRuns.slice(0, 5).map((run) => <small key={run.id}>{run.status} · 회귀 {run.regressionCount} · {run.evaluatorVersion}</small>)}
        </section>
      </> : null}
    </div>
  );
}
