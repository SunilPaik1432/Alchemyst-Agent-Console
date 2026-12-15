import { z } from "zod";

const seq = z.number().int().positive();
const id = z.string().min(1);
const object = z.custom<Record<string, unknown>>(v =>
  typeof v === "object" && v !== null && !Array.isArray(v));
const stream = { seq, stream_id: id };
const tool = { ...stream, call_id: id };
const schema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("TOKEN"), ...stream, text: z.string() }),
  z.strictObject({ type: z.literal("TOOL_CALL"), ...tool, tool_name: id, args: object }),
  z.strictObject({ type: z.literal("TOOL_RESULT"), ...tool, result: object }),
  z.strictObject({ type: z.literal("CONTEXT_SNAPSHOT"), seq, context_id: id, data: object }),
  z.strictObject({ type: z.literal("STREAM_END"), ...stream }),
  z.strictObject({ type: z.literal("PING"), seq, challenge: z.string() }),
  z.strictObject({ type: z.literal("ERROR"), seq, code: id, message: z.string() }),
]);
export type Frame = z.infer<typeof schema>;
export type TraceEvent = (Frame | {type:"PONG"; echo:string; seq:number}) & {at:number};
export function parse(raw: unknown): Frame | undefined {
  if (typeof raw !== "string") return;
  try { return schema.safeParse(JSON.parse(raw)).data; }
  catch { return; }
}

export class Inbox {
  private pending = new Map<number, Frame>();
  applied = 0;
  committed = 0;
  has(seq: number) { return seq <= this.applied || this.pending.has(seq); }
  push(frame: Frame) {
    const batch: Frame[] = [];
    if (!this.has(frame.seq)) this.pending.set(frame.seq, frame);
    for (;;) {
      const next = this.pending.get(this.applied + 1);
      if (!next) return batch;
      this.pending.delete(++this.applied);
      batch.push(next);
    }
  }
  commit(seq: number) {
    if (seq <= this.applied) this.committed = Math.max(seq, this.committed);
  }
}
export const retryDelay = (attempt: number) => Math.min(10000, 500 * 2 ** attempt);

