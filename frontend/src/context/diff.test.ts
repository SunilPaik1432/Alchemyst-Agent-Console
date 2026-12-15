import { expect, it } from "vitest";
import { children } from "./diff";

it("compares branches independent of key order and highlights nested changes", () => {
  const old = { list: [{ a: 1 }, null], object: { a: 1, b: 2 }, lost: null };
  const next = { list: [{ a: 2 }], object: { b: 2, a: 1 }, fresh: false };
  const rows = children(old, next).page(0, 4);
  expect(rows.map(r => r.change)).toEqual(["changed", "same", "added", "removed"]);
  expect(children(rows[0].previous, rows[0].value).page(0, 2).map(r => r.change)).toEqual(["changed", "removed"]);
  expect(children(old.list[0], next.list[0]).page(0, 1)[0]).toMatchObject({key:"a", previous:1, value:2, change:"changed"});
});

it("distinguishes array replacements, prototype names and null", () => {
  expect(children({ a: [] }, { a: {} }).page(0, 1)[0].change).toBe("changed");
  expect(children({}, { constructor: null }).page(0, 1)[0].change).toBe("added");
});

it("pages a large baseline without materializing all rows", () => {
  const data = Array.from({length: 20000}, (_, i) => ({ i, description: "x".repeat(40) }));
  const list = children(undefined, data, true);
  expect(list.length).toBe(20000);
  expect(list.page(19999, 40)).toEqual([{ key: "19999", previous: undefined, value: data[19999], change: "same" }]);
});
