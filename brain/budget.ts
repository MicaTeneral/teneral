/** A request limit, not a guess about the model that will receive it. */
export function requestBudget(value: unknown, name = 'request budget'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer in characters`);
  }
  return value;
}

/** Only an absent setting leaves time of one's own uncapped. */
export function dailyOwnCap(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n)) {
    throw new Error('TENERAL_OWN_TOKENS_DAY must be a nonnegative safe integer in decimal digits; unset it for no cap.');
  }
  return n;
}
