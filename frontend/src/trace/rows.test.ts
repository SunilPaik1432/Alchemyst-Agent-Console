import { describe, it, expect } from "vitest";
import type { TraceEvent } from "../protocol";
import { groupEvents, matches, contains } from "./rows";

function token(seq: number, text: string, stream_id = "a"): TraceEvent {
  return { seq, type: "TOKEN", text, stream_id, at: seq * 30 };
}

describe("trace index", () => {
  it("coalesces contiguous stream tokens, preserving whitespace, elapsed time and selection", () => {
    const events = [token(1, "hello "), token(2, "Wo"), token(3, "rld"), token(4, "!", "b")];
    const { rows } = groupEvents(events);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ text: "hello World", duration: 60, count: 3 });
    expect(matches(rows[0], "TOKEN", "o wo")).toBe(true);
    expect(matches(rows[0], "PING", "hello")).toBe(false);
    expect(contains(rows[0], 2)).toBe(true);
    expect(contains(rows[0], 4)).toBe(false);
  });

  it("retains heartbeat pairs and stable rows while appending a batch", () => {
    const events: TraceEvent[] = [
      token(1, "first"),
      { type: "PING", challenge: "", seq: 2, at: 60 },
      { type: "PONG", echo: "", seq: 2, at: 61 },
      token(3, "second"),
    ];
    const prev = groupEvents(events);
    const next = groupEvents([...events, token(4, " part"), token(5, " two")], prev);
    expect(next.rows.map(r => r.key)).toEqual(["TOKEN1", "PING2", "PONG2", "TOKEN3"]);
    expect(next.rows[0]).toBe(prev.rows[0]);
    expect(next.rows[3].text).toBe("second part two");
    expect(prev.rows[3].text).toBe("second");
    expect(groupEvents([token(1, "reset")], next).rows).toHaveLength(1);
  });

  it("searches nested context and tool content", () => {
    const { rows } = groupEvents([
      { type: "CONTEXT_SNAPSHOT", seq: 1, at: 10, context_id: "a", data: { nested: ["Revenue"] } },
      { type: "TOOL_CALL", seq: 2, at: 12, stream_id: "b", call_id: "tc", tool_name: "lookup", args: { metric: "Revenue" } },
    ]);
    expect(rows.filter(r => matches(r, "", "revenue"))).toHaveLength(2);
    expect(rows.filter(r => matches(r, "TOOL_CALL", "REVENUE"))).toEqual([rows[1]]);
  });
});
