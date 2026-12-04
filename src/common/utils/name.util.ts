import { Transform } from 'class-transformer';

// Trims and collapses inner whitespace so "Cloud  Computing " and
// "Cloud Computing" are the same name before any uniqueness check.
export function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export const NormalizeName = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeName(value) : value,
  );

// Tags are often typed or pasted as a comma/semicolon-separated list, which
// leaves a stray separator on the name ("AI Agents,") that then escapes the
// uniqueness check against the clean "AI Agents".
export function normalizeTagName(value: string): string {
  return normalizeName(value.replace(/^[\s,;]+|[\s,;]+$/g, ''));
}

export const NormalizeTagName = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeTagName(value) : value,
  );
