"use client";

import { FlaskConical, LoaderCircle, Play, RadioTower, Send } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { schedioApi } from "@/lib/client/schedioApi";
import type { AutomationWorkspacePayload } from "@/types/automation";
import type {
  DeliveryAttempt,
  DeliveryTarget,
  EvaluationFixture,
  EvaluationRun,
  EvaluationSuite,
  TriggerDefinition,
} from "@/types/platform";

export function AutomationLab({
  workspace,
  onRefresh,
  onMessage,
}: {
  workspace: AutomationWorkspacePayload;
  onRefresh: () => Promise<void>;
  onMessage: (message: string, tone?: "success" | "error") => void;
}) {
  const [triggers, setTriggers] = useState<TriggerDefinition[]>([]);
  const [targets, setTargets] = useState<DeliveryTarget[]>([]);
  const [attempts, setAttempts] = useState<DeliveryAttempt[]>([]);
  const [suites, setSuites] = useState<EvaluationSuite[]>([]);
  const [evaluationRuns, setEvaluationRuns] = useState<EvaluationRun[]>([]);
  const [busy, setBusy] = useState("");
  const [comparison, setComparison] = useState<Record<string, unknown>>();
  const automationId = workspace.automation.id;

  const load = useCallback(async () => {
    try {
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
  }, [automationId, onMessage]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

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
      await schedioApi.updateTrigger(automationId, { triggerId: trigger.id, missedRunPolicy });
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
      <section className="lab-card">
        <header><FlaskConical aria-hidden="true" /><div><span>Replay & Scenario Lab</span><h2>체크포인트 재현·비교</h2></div></header>
        <form onSubmit={replay}>
          <select name="runId" required>{workspace.runs.filter((run) => run.artifact).map((run) => <option key={run.id} value={run.id}>{new Date(run.createdAt).toLocaleString("ko-KR")} · {run.status}</option>)}</select>
          <select name="mode" defaultValue="same_evidence"><option value="same_evidence">같은 근거</option><option value="refresh_evidence">근거 새로 수집</option></select>
          <input name="name" placeholder="시나리오 이름" />
          <textarea name="overrides" rows={3} defaultValue="{}" aria-label="변수 override JSON" />
          <button className="primary-button" type="submit" disabled={Boolean(busy)}>{busy === "replay" ? <LoaderCircle className="spin" size={14} /> : <Play size={14} />} Replay</button>
        </form>
        {comparison ? <pre>{JSON.stringify(comparison, null, 2)}</pre> : null}
      </section>

      <section className="lab-card">
        <header><RadioTower aria-hidden="true" /><div><span>Triggers</span><h2>이벤트·서명 Webhook</h2></div></header>
        <form onSubmit={createTrigger}>
          <select name="triggerType"><option value="event">내부 이벤트</option><option value="webhook">서명 Webhook</option></select>
          <input name="name" required placeholder="Trigger 이름" />
          <input name="endpoint" required placeholder="이벤트 이름 또는 16자 이상 secret" />
          <select name="missedRunPolicy"><option value="run_once">누락 시 한 번 실행</option><option value="skip">누락 건너뜀</option><option value="catch_up">누락분 따라잡기</option></select>
          <button className="secondary-button" type="submit" disabled={Boolean(busy)}>등록</button>
        </form>
        <div className="lab-list">{triggers.map((trigger) => <p key={trigger.id}><strong>{trigger.name}</strong><small>{trigger.triggerType} · {trigger.id}</small><select aria-label={`${trigger.name} missed-run policy`} value={trigger.missedRunPolicy} disabled={Boolean(busy)} onChange={(event) => void changeMissedRunPolicy(trigger, event.target.value as "skip" | "run_once" | "catch_up")}><option value="run_once">누락 시 한 번 실행</option><option value="skip">누락 건너뜀</option><option value="catch_up">누락분 따라잡기</option></select></p>)}</div>
      </section>

      <section className="lab-card">
        <header><Send aria-hidden="true" /><div><span>Delivery</span><h2>리포트 전달 대상</h2></div></header>
        <form onSubmit={createDelivery}>
          <select name="channel"><option value="in_app">In-app</option><option value="webhook">HTTPS Webhook</option><option value="email">Email descriptor</option><option value="slack">Slack descriptor</option><option value="notion">Notion descriptor</option></select>
          <input name="name" required placeholder="대상 이름" />
          <input name="destination" placeholder="Webhook URL 또는 목적지" />
          <button className="secondary-button" type="submit" disabled={Boolean(busy)}>등록</button>
        </form>
        <div className="lab-list">{targets.map((target) => <p key={target.id}><strong>{target.name}</strong><small>{target.channel} · {target.enabled ? "활성" : "중지"}</small></p>)}</div>
        {attempts.slice(0, 5).map((attempt) => <small key={attempt.id}>{attempt.status} · run {attempt.runId}</small>)}
      </section>

      <section className="lab-card lab-card-wide">
        <header><FlaskConical aria-hidden="true" /><div><span>Evaluation Harness</span><h2>Golden fixture 회귀 평가</h2></div></header>
        <form onSubmit={createSuite}>
          <input name="name" required placeholder="Suite 이름" />
          <textarea name="fixtures" rows={7} defaultValue={JSON.stringify([{ id: "baseline", name: "Baseline", variables: {}, expected: { schemaMustPass: true, minimumCitationCoverage: 0 } }], null, 2)} />
          <button className="secondary-button" type="submit" disabled={Boolean(busy)}>버전 저장</button>
        </form>
        <div className="lab-list">{suites.map((suite) => <p key={suite.id}><strong>{suite.name} v{suite.version}</strong><small>{suite.fixtures.length} fixtures</small><button type="button" onClick={() => void runSuite(suite.id)} disabled={Boolean(busy)}>평가 실행</button></p>)}</div>
        {evaluationRuns.slice(0, 5).map((run) => <small key={run.id}>{run.status} · 회귀 {run.regressionCount} · {run.evaluatorVersion}</small>)}
      </section>
    </div>
  );
}
