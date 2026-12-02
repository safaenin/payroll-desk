import type { State } from './domain';

/** Resolve historical/import codes without rewriting immutable financial records. */
export function employeeCode(state: State, code: string): string {
  const visited = new Set<string>();
  let current = code;
  for (;;) {
    if (visited.has(current)) throw new Error('Employee code links contain a cycle.');
    visited.add(current);
    const next = state.mergedEmployees?.find((e) => e.code === current)?.mergedInto;
    if (!next) return current;
    current = next;
  }
}
export function sameEmployee(state: State, a: string, b: string) {
  return employeeCode(state, a) === employeeCode(state, b);
}
