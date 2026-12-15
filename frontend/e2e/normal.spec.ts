import { expect, test } from "@playwright/test";

type Log = { type: string; verdict: string; data: { latency_ms?: number; call_id?: string } };
test("normal server matches the ordered wire stream, renders report diffs and meets deadlines", async ({ page, request }) => {
  const port=process.env.NORMAL_PORT ?? "4747";
  const server = "http://127.0.0.1:"+port;
  if(port!=="4747")await page.addInitScript(port=>{
    Object.defineProperty(window,"Worker",{value:undefined});
    window.WebSocket=class extends WebSocket {
      constructor(url:string|URL,protocols?:string|string[]){
        super(String(url).replace("localhost:4747/ws","localhost:"+port+"/ws"),protocols);
      }
    };
  },port);
  const logs = async (): Promise<Log[]> => (await request.get(server + "/log")).json();
  expect(await (await request.get(server + "/health")).json()).toMatchObject({ mode: "normal" });
  const offset = (await logs()).length;
  const tokens: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  let end = false;
  let callId: string | undefined;
  let callAt = 0;
  let ackAt = 0;
  page.on("websocket", ws => {
    ws.on("framereceived", ({ payload }) => {
      const frame = JSON.parse(payload.toString());
      if (frame.type === "TOKEN") tokens.push(frame.text);
      if (frame.type === "TOOL_CALL") {
        callAt = Date.now();
        callId = frame.call_id;
      }
      if (frame.type === "STREAM_END") end = true;
    });
    ws.on("framesent", ({ payload }) => {
      if (JSON.parse(payload.toString()).type === "TOOL_ACK") ackAt = Date.now();
    });
  });
  await page.goto("/");
  await expect(page.locator("[data-status]")).toContainText(/connected/i);
  await page.locator("textarea").fill("Summarize the Q3 financial report");
  await page.getByRole("button", { name: /^send$/i }).click();
  await expect(page.locator("[data-token]").first()).toBeVisible();
  expect(end).toBe(false);
  await expect.poll(() => end, { timeout: 15000 }).toBe(true);
  expect(tokens.length).toBeGreaterThan(20);
  await expect.poll(async () => (await page.locator("[data-token]").allTextContents()).join("")).toBe(tokens.join(""));
  await expect(page.locator("[data-call]")).toContainText("lookup_metric");
  expect(callId).toBeTruthy();
  expect(ackAt).toBeGreaterThanOrEqual(callAt);
  expect(ackAt - callAt).toBeLessThan(2000);
  await page.screenshot({ path: "../docs/normal.png", animations: "disabled" });
  await page.getByRole("button", { name: /^context$/i }).click();
  await expect(page.getByTestId("context-tree").locator("[data-change=added]").first()).toBeVisible();
  await page.screenshot({ path: "../docs/context.png", animations: "disabled" });
  const recent = async () => (await logs()).slice(offset);
  await expect.poll(async () => (await recent()).some(m => m.type === "PONG"), { timeout: 18000 }).toBe(true);
  const entries = await recent();
  console.log("normal /log", JSON.stringify(entries), "ACK ms", ackAt - callAt, "tokens", tokens.length);
  expect(entries.filter(e => e.verdict !== "ok")).toEqual([]);
  expect(entries.filter(e => e.type === "TOOL_ACK").map(e => e.data.call_id)).toEqual([callId]);
  for (const entry of entries.filter(e => e.type === "PONG")) expect(entry.data.latency_ms).toBeLessThan(3000);
  expect(errors).toEqual([]);
});
