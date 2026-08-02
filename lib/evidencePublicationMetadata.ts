export function evidencePublicationMetadataLabel(
  sourceType: string,
  value: string | null | undefined,
  field: "publisher" | "publishedAt",
) {
  if (value) return value;
  if (sourceType === "runtime_variable") return `${field} 해당 없음`;
  return `${field} 정보 없음`;
}
