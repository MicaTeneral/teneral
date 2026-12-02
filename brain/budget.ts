/** A request limit, not a guess about the model that will receive it. */
export function requestBudget(value: unknown, name = 'request budget'): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer in characters`);
  }
  return value;
}
