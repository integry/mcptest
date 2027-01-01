// Shared by the browser history and offline tools; importing the marker must
// not pull in the report evaluator or its network transports.
export const REDACTED_VALUE = '[REDACTED]' as const;

export const containsRedaction = (value: unknown): boolean => {
  if (typeof value === 'string') return value.includes(REDACTED_VALUE);
  if (Array.isArray(value)) return value.some(containsRedaction);
  return value !== null && typeof value === 'object'
    && Object.entries(value).some(([key, child]) => key.includes(REDACTED_VALUE) || containsRedaction(child));
};
