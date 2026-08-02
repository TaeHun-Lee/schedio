import { projectReportData, type ReportProjectionNode } from "@/lib/reportProjection";
import type { JsonSchema, JsonValue } from "@/types/domain";

function ReportNode({ node, depth = 0 }: { node: ReportProjectionNode; depth?: number }) {
  if (node.kind === "value" || node.kind === "truncated") {
    return (
      <div className="report-data-value" data-value-type={node.valueType ?? node.kind}>
        <span>{node.label}</span>
        <p>{node.value}</p>
      </div>
    );
  }
  return (
    <section className="report-data-group" aria-label={node.label}>
      <h4>{node.label}</h4>
      {node.children?.length ? (
        <div className={depth === 0 ? "report-data-grid" : "report-data-nested"}>
          {node.children.map((child) => (
            <ReportNode key={`${child.path}:${child.label}`} node={child} depth={depth + 1} />
          ))}
        </div>
      ) : <p className="report-data-empty">표시할 항목이 없습니다.</p>}
    </section>
  );
}

export function ReportDataRenderer({
  data,
  schema,
  compatibilityMode = "current_verified",
}: {
  data: JsonValue;
  schema?: JsonSchema | null;
  compatibilityMode?: "current_verified" | "legacy_unverified";
}) {
  const legacy = compatibilityMode === "legacy_unverified";
  const projection = projectReportData(data, legacy ? null : schema);
  return (
    <section
      className="report-data-renderer"
      role="region"
      tabIndex={0}
      aria-label="도메인 데이터 리포트"
      data-testid="domain-data-report"
    >
      <header>
        <div>
          <h3>도메인 데이터</h3>
          <span>{legacy
            ? "과거 envelope · 검증되지 않은 범용 보기"
            : projection.schemaDriven
              ? "고정된 Report Schema"
              : "제한된 범용 호환 보기"}</span>
        </div>
        {projection.truncated ? <strong>표시 한도 적용</strong> : null}
      </header>
      {legacy ? (
        <p className="report-schema-warning" role="status" data-testid="legacy-domain-data-warning">
          과거 결과의 domainData를 수정하지 않고 제한된 범용 보기로 표시합니다. 현재 Schema로 검증된 데이터가 아닙니다.
        </p>
      ) : null}
      {projection.schemaWarning ? (
        <p className="report-schema-warning" role="status" data-testid="report-schema-warning">
          {projection.schemaWarning}
        </p>
      ) : null}
      {projection.nodes.map((node) => <ReportNode key={node.path || "root"} node={node} />)}
    </section>
  );
}
