import type { CalendarProviderDescriptor } from "@/types/domain";

export function exactCalendarProviderValue(provider: CalendarProviderDescriptor) {
  return `calendar-provider/${provider.id}/${provider.version}/${provider.implementationDigest}`;
}

export function canonicalCalendarProviderSelection(
  value: string | undefined,
  providers: readonly CalendarProviderDescriptor[],
) {
  if (!value) return "";
  const provider = providers.find((candidate) => (
    exactCalendarProviderValue(candidate) === value || candidate.aliases.includes(value)
  ));
  return provider ? exactCalendarProviderValue(provider) : value;
}
