import { expect, test } from "@playwright/test";

type Log = { type: string; verdict: string; data: { latency_ms?: number; last_seq?: number } };
test("official chaos server preserves the greeting and accepts RESUME and PONG", async ({ page, request }) => {
  test.setTimeout(120000);
  const server = "http://127.0.0.1:4748";
  const logs = async (): Promise<Log[]> => (await request.get(server + "/log")).json();
  expect(await (await request.get(server + "/health")).json()).toMatchObject({ mode: "chaos" });
  const offset = (await logs()).length;
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  // Close a real socket after all 14 greeting tokens if chaos has not already dropped it.
  // A new backend connection aborts future generation, so wait for a complete phrase.
  // Playwright routes and socket overrides operate on the page global.
  await page.addInitScript(()=>Object.defineProperty(window,"Worker",{value:undefined}));
  await page.addInitScript(() => {
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        window.addEventListener("test-disconnect", () => this.close(), { once: true });
      }
    };
  });
  const connections: string[][] = [];
  const seqs: number[] = [];
  page.on("websocket", ws => {
    const sent: string[] = [];
    connections.push(sent);
    ws.on("framesent", ({ payload }) => sent.push(JSON.parse(payload.toString()).type));
    ws.on("framereceived", ({ payload }) => seqs.push(JSON.parse(payload.toString()).seq));
  });
  await page.goto("/?port=4748");
  await expect(page.locator("[data-status]")).toContainText(/connected/i);
  await page.locator("textarea").fill("hello");
  await page.getByRole("button", { name: /^send$/i }).click();
  const greeting = "Hello! I'm the Alchemyst Agent. I can help you analyze data, look up metrics, retrieve context, and generate reports from your connected data sources. What would you like to explore today?";
  const rendered = async () => (await page.locator("[data-token]").allTextContents()).join("");
  await expect.poll(rendered, { timeout: 90000 }).toBe(greeting);
  if (connections.length === 1) await page.evaluate(() => window.dispatchEvent(new Event("test-disconnect")));
  const recent = async () => (await logs()).slice(offset);
  await expect.poll(() => connections[1]?.[0]).toBe("RESUME");
  await expect.poll(async () => (await recent()).some(e => e.type === "RESUME")).toBe(true);
  await expect.poll(async () => (await recent()).some(e => e.type === "PONG"), { timeout: 20000 }).toBe(true);
  const entries = await recent();
  console.log("chaos /log", JSON.stringify(entries), "wire order", seqs.join(","));
  expect(entries.filter(e => e.verdict !== "ok")).toEqual([]);
  expect(connections.length).toBeGreaterThan(1);
  for (const outbound of connections.slice(1)) expect(outbound[0]).toBe("RESUME");
  for (const pong of entries.filter(e => e.type === "PONG")) expect(pong.data.latency_ms).toBeLessThan(3000);
  expect(await rendered()).toBe(greeting);
  expect(errors).toEqual([]);
});

