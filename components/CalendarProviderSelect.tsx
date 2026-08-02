"use client";

import type { ChangeEvent } from "react";
import type { CalendarProviderDescriptor } from "@/types/domain";
import { canonicalCalendarProviderSelection, exactCalendarProviderValue } from "@/lib/calendarProviderAuthoring";

export function CalendarProviderSelect({
  providers,
  value,
  defaultValue,
  name = "calendarRef",
  ariaLabel,
  onChange,
}: {
  providers: readonly CalendarProviderDescriptor[];
  value?: string;
  defaultValue?: string;
  name?: string;
  ariaLabel: string;
  onChange?: (value: string) => void;
}) {
  const controlled = value !== undefined;
  const selected = canonicalCalendarProviderSelection(controlled ? value : defaultValue, providers);
  const selectedProvider = providers.find((provider) => exactCalendarProviderValue(provider) === selected);
  const unresolvedSelection = selected !== "" && !selectedProvider;
  const handleChange = (event: ChangeEvent<HTMLSelectElement>) => onChange?.(event.target.value);
  return (
    <span className="calendar-provider-field">
      <select
        key={controlled ? undefined : selected}
        name={name}
        aria-label={ariaLabel}
        {...(controlled ? { value: selected } : { defaultValue: selected })}
        onChange={handleChange}
      >
        <option value="">No provider — weekdays and user holidays</option>
        {unresolvedSelection ? (
          <option value={selected}>Unavailable exact provider — update required</option>
        ) : null}
        {providers.map((provider) => (
          <option key={`${provider.id}@${provider.version}`} value={exactCalendarProviderValue(provider)}>
            {provider.label} · {provider.coverage.startDate}–{provider.coverage.endDate}
          </option>
        ))}
      </select>
      {unresolvedSelection ? (
        <small role="alert">The saved exact calendar provider is unavailable. Saving will fail closed until it is replaced.</small>
      ) : selectedProvider ? (
        <small>
          {selectedProvider.description} Timezone: {selectedProvider.supportedTimezones.join(", ")}.
          Exact version {selectedProvider.version}.
        </small>
      ) : null}
    </span>
  );
}
