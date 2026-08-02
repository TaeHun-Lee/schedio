"use client";

import { useState } from "react";
import {
  buildMemoryUiActionInput,
  buildMemoryUiRecordPatch,
  defaultMemoryUiSchema,
  fallbackMemoryUiFields,
  formatMemoryUiValue,
  readMemoryUiPointer,
  recordMatchesMemoryUiView,
} from "@/lib/memoryUiSchema";
import type {
  JsonValue,
  MemoryMutationOperation,
  MemoryRecord,
  MemoryUiField,
  MemoryUiSchema,
} from "@/types/domain";

function inputValue(value: JsonValue | undefined) {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function Field({ field, initialValue }: { field: MemoryUiField; initialValue?: JsonValue }) {
  const common = {
    name: field.id,
    required: field.required,
    placeholder: field.placeholder,
    defaultValue: inputValue(initialValue),
    "aria-label": field.label,
  };
  return (
    <label className="memory-ui-field">
      <span>{field.label}{field.required ? " *" : ""}</span>
      {field.control === "select" ? (
        <select {...common} defaultValue={inputValue(initialValue)}>
          {!field.required ? <option value="">선택 안 함</option> : null}
          {field.options?.map((option) => <option key={`${field.id}-${String(option.value)}`} value={String(option.value)}>{option.label}</option>)}
        </select>
      ) : field.control === "textarea" ? (
        <textarea {...common} rows={3} />
      ) : (
        <input
          {...common}
          type={field.control}
          min={field.min}
          max={field.max}
          step={field.step}
        />
      )}
    </label>
  );
}

function parseCompactValue(raw: string): JsonValue {
  const value = raw.trim();
  if (!value) return "";
  try { return JSON.parse(value) as JsonValue; } catch { return value; }
}

export function MemorySchemaRenderer({
  records,
  schema,
  busy,
  canRunActions,
  onPreview,
  onAction,
}: {
  records: MemoryRecord[];
  schema?: MemoryUiSchema;
  busy: boolean;
  canRunActions: boolean;
  onPreview: (operations: MemoryMutationOperation[]) => Promise<boolean>;
  onAction: (mappingId: string | undefined, input: JsonValue) => Promise<boolean>;
}) {
  const activeSchema = schema ?? defaultMemoryUiSchema();
  const [error, setError] = useState("");

  async function guarded(action: () => Promise<boolean>) {
    setError("");
    try { return await action(); } catch (cause) {
      setError(cause instanceof Error ? cause.message : "입력을 확인하지 못했습니다.");
      return false;
    }
  }

  return (
    <section className="memory-ui-workspace" aria-labelledby="memory-ui-title">
      <header>
        <div><span>선언형 메모리 화면</span><h3 id="memory-ui-title">{activeSchema.title}</h3></div>
        {activeSchema.description ? <p>{activeSchema.description}</p> : null}
      </header>
      {activeSchema.recordViews.map((view) => {
        const visible = records.filter((record) => recordMatchesMemoryUiView(record, view));
        return (
          <section className="memory-ui-view" key={view.id} aria-labelledby={`memory-view-${view.id}`}>
            <div><h4 id={`memory-view-${view.id}`}>{view.title}</h4>{view.description ? <p>{view.description}</p> : null}</div>
            <div
              className="memory-ui-table-scroll"
              role="region"
              tabIndex={0}
              aria-label={`${view.title} 표`}
            >
              <table>
                <thead><tr>{view.columns.map((column) => <th key={column.id} scope="col">{column.label}</th>)}<th scope="col">작업</th></tr></thead>
                <tbody>
                  {visible.map((record) => {
                    const editFields = view.editFields?.length ? view.editFields : fallbackMemoryUiFields(record);
                    return (
                      <tr key={record.id}>
                        {view.columns.map((column) => <td key={column.id} data-label={column.label}>{formatMemoryUiValue(readMemoryUiPointer(record, column.path), column.format)}</td>)}
                        <td data-label="작업">
                          <details className="memory-ui-edit">
                            <summary>{view.editLabel ?? "빠른 편집"}</summary>
                            <form onSubmit={async (event) => {
                              event.preventDefault();
                              const data = new FormData(event.currentTarget);
                              await guarded(() => onPreview([{ operation: "patch", recordId: record.id, patch: buildMemoryUiRecordPatch(record, editFields, Object.fromEntries([...data.entries()].map(([key, value]) => [key, String(value)]))) }]));
                            }}>
                              <div className="memory-ui-fields">{editFields.map((field) => <Field key={field.id} field={field} initialValue={readMemoryUiPointer(record, field.path)} />)}</div>
                              <div className="memory-ui-buttons"><button className="secondary-button" type="submit" disabled={busy}>변경 미리보기</button><button className="danger-button" type="button" disabled={busy} onClick={() => void guarded(() => onPreview([{ operation: "remove", recordId: record.id }]))}>제거 미리보기</button></div>
                            </form>
                          </details>
                        </td>
                      </tr>
                    );
                  })}
                  {!visible.length ? <tr><td colSpan={view.columns.length + 1}>표시할 레코드가 없습니다.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {activeSchema.actions.length ? <div className="memory-ui-actions" aria-label="선언형 작업">{activeSchema.actions.map((action) => (
        <form key={action.id} className="memory-ui-action" onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const raw = Object.fromEntries([...data.entries()].map(([key, value]) => [key, String(value)]));
          if (await guarded(() => onAction(action.mappingId, buildMemoryUiActionInput(action, raw)))) event.currentTarget.reset();
        }}>
          <h4>{action.title}</h4>
          {action.description ? <p>{action.description}</p> : null}
          <div className="memory-ui-fields">{action.fields.map((field) => <Field key={field.id} field={field} />)}</div>
          {!canRunActions ? <p className="field-help">구조화 작업 미리보기에는 완료된 실행이 하나 이상 필요합니다.</p> : null}
          <button className="primary-button" type="submit" disabled={busy || !canRunActions}>{action.submitLabel}</button>
        </form>
      ))}</div> : null}

      <form className="memory-ui-quick-create" onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const created = await guarded(() => onPreview([{
          operation: "create",
          namespace: String(data.get("namespace")),
          recordType: String(data.get("recordType")),
          key: String(data.get("key") ?? "") || undefined,
          label: String(data.get("label")),
          value: parseCompactValue(String(data.get("value") ?? "")),
          managementState: "tracking",
          priority: 50,
          tags: [],
        }]));
        if (created) form.reset();
      }}>
        <h4>빠른 레코드 추가</h4>
        <div className="memory-ui-fields"><label><span>그룹 *</span><input name="namespace" required /></label><label><span>유형 *</span><input name="recordType" required /></label><label><span>키</span><input name="key" /></label><label><span>이름 *</span><input name="label" required /></label><label><span>값 *</span><input name="value" required /></label></div>
        <button className="secondary-button" type="submit" disabled={busy} data-testid="memory-update-focus">추가 미리보기</button>
      </form>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </section>
  );
}
