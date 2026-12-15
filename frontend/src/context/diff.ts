export type Change = "added" | "removed" | "changed" | "same";

export function branch(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// JSON is acyclic. Walk iteratively so deeply nested input cannot exhaust the stack.
function equal(a: unknown, b: unknown): boolean {
  const stack: [unknown, unknown][] = [[a, b]];
  while (stack.length) {
    const [left, right] = stack.pop()!;
    if (left === right) continue;
    if (!branch(left) || !branch(right) || Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    for (const key of keys) {
      if (!Object.hasOwn(right, key)) return false;
      if (left[key] !== right[key]) stack.push([left[key], right[key]]);
    }
  }
  return true;
}

// Only enumerate immediate children. The first snapshot provides a neutral baseline.
export function children(before: unknown, after: unknown, baseline = false) {
  const old = branch(before) ? before : {};
  const current = branch(after) ? after : {};
  const keys = Object.keys(current);
  for (const key of Object.keys(old)) {
    if (!Object.hasOwn(current, key)) keys.push(key);
  }
  return {
    length: keys.length,
    page(start: number, size: number) {
      return keys.slice(start, start + size).map(key => {
        const previous = Object.hasOwn(old, key) ? old[key] : undefined;
        const value = Object.hasOwn(current, key) ? current[key] : undefined;
        const change: Change = baseline ? "same" : previous === undefined ? "added"
          : value === undefined ? "removed" : equal(previous, value) ? "same" : "changed";
        return { key, previous, value, change };
      });
    },
  };
}
