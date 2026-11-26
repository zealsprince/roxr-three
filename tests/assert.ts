// The two assertions the tests need, so they need no package beyond three.

export function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

const json = (value: unknown) => JSON.stringify(value, (_, v) => typeof v === "bigint" ? `${v}n` : v);

export function assertEquals<T>(actual: T, expected: T, message?: string): void {
  const a = json(actual);
  const b = json(expected);
  if (a !== b) throw new Error(message ?? `expected ${b}, got ${a}`);
}

export function assertNear(actual: number, expected: number, within: number, message?: string): void {
  if (!(Math.abs(actual - expected) <= within)) {
    throw new Error(message ?? `expected ${expected} within ${within}, got ${actual}`);
  }
}
