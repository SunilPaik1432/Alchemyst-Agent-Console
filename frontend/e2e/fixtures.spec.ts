import { expect, test, type WebSocketRoute, type Page } from "@playwright/test";

async function session(page: Page) {
  const sockets: WebSocketRoute[] = [];
  const messages: Record<string, unknown>[][] = [];
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  // Playwright routes and socket overrides operate on the page global.
  await page.addInitScript(()=>Object.defineProperty(window,"Worker",{value:undefined}));
  await page.routeWebSocket("**/ws", socket => {
    sockets.push(socket);
    const sent: Record<string, unknown>[] = [];
    messages.push(sent);
    socket.onMessage(data => sent.push(JSON.parse(data.toString())));
  });
  await page.goto("/");
  await expect(page.locator("[data-status]")).toContainText(/connected/i);
  await page.locator("textarea").fill("Compare datasets");
  await page.getByRole("button", { name: /^send$/i }).click();
  await expect.poll(() => messages[0]).toContainEqual({ type: "USER_MESSAGE", content: "Compare datasets" });
  return {
    send: (...events: object[]) => {
      for (const event of events) sockets[sockets.length - 1].send(JSON.stringify(event));
    },
    tokens: async () => (await page.locator("[data-token]").allTextContents()).join(""),
    sockets, messages, errors,
  };
}

const stream_id = "stream";
const token = (seq: number, text: string) => ({ type: "TOKEN", seq, text, stream_id });
const call = (seq: number, call_id: string) => ({
  type: "TOOL_CALL", seq, stream_id, call_id, tool_name: "lookup_" + call_id, args: { count: 42 },
});
const result = (seq: number, call_id: string) => ({
  type: "TOOL_RESULT", seq, stream_id, call_id, result: { key: "returned_" + call_id },
});

test("rapid calls stay mounted through a drop, replay and reversed results", async ({ page }) => {
  const { send, tokens, sockets, messages, errors } = await session(page);
  send(token(2, "beta "), token(2, "beta "), token(1, "alpha "));
  await expect.poll(tokens).toBe("alpha beta ");
  const text = page.locator("[data-token]").first();
  const frozen = await text.elementHandle();
  const bounds = await text.boundingBox();
  const start = Date.now();
  send(call(3, "a"), call(4, "b"), call(4, "b"));
  const cards = page.locator("[data-call]");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText(/waiting/i);
  await expect(cards.last()).toContainText(/waiting/i);
  await expect.poll(() => messages[0].filter(m => m.type === "TOOL_ACK")).toEqual([
    { type: "TOOL_ACK", call_id: "a" }, { type: "TOOL_ACK", call_id: "b" },
  ]);
  expect(Date.now() - start).toBeLessThan(2000);
  expect(await text.boundingBox()).toEqual(bounds);
  send(token(7, "omega"));
  const dropped = Date.now();
  await sockets[0].close({ code: 1011, reason: "fixture disconnect" });
  await expect(page.locator("[data-status]")).toContainText(/reconnecting/i, { timeout: 500 });
  expect(Date.now() - dropped).toBeLessThan(500);
  await expect(cards.first()).toContainText(/waiting/i);
  await expect.poll(() => messages[1]?.[0]).toEqual({ type: "RESUME", last_seq: 4 });
  expect(Date.now() - dropped).toBeGreaterThanOrEqual(490);
  send(call(4, "b"), result(6, "a"), result(5, "b"), token(7, "omega"), { type: "STREAM_END", stream_id, seq: 8 });
  await expect.poll(tokens).toBe("alpha beta omega");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("returned_a");
  await expect(cards.last()).toContainText("returned_b");
  expect(messages[1].filter(m => m.type === "TOOL_ACK")).toEqual([]);
  expect(await frozen.evaluate(el => el.isConnected)).toBe(true);
  expect(errors).toEqual([]);
});

test("invalid frames cannot occupy a sequence slot or block an urgent empty PONG", async ({ page }) => {
  const { sockets, messages, send, tokens, errors } = await session(page);
  sockets[0].send("{truncated");
  send({ type: "TOKEN", seq: 1, text: 123, stream_id }, { type: "PING", seq: 2, challenge: "" });
  await expect.poll(() => messages[0], { timeout: 2900 }).toContainEqual({ type: "PONG", echo: "" });
  send(token(1, "ready"), { type: "PING", seq: 3, challenge: " exact " }, token(4, "!"));
  await expect.poll(tokens).toBe("ready!");
  expect(messages[0].filter(m => m.type === "PONG")).toEqual([
    { type: "PONG", echo: "" }, { type: "PONG", echo: " exact " },
  ]);
  expect(sockets).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("a 900 KB context stays navigable during a 100-token burst", async ({ page }) => {
  const { send, tokens, errors } = await session(page);
  const snapshot = (seq: number, data: object) => ({
    type: "CONTEXT_SNAPSHOT", seq, context_id: "warehouse", data,
  });
  const tables = Array.from({ length: 10000 }, (_, id) => ({ id, value: "z".repeat(90) }));
  send(snapshot(1, { tables }), snapshot(2, { tables, latest: true }));
  await page.getByRole("button", { name: /^context$/i }).click();
  const tree = page.getByTestId("context-tree");
  await expect(tree.locator("[data-change=added]").first()).toBeVisible();
  await page.getByRole("button", { name: /expand tables/i }).click();
  expect(await tree.locator("*").count()).toBeLessThan(3000);
  const burst = Array.from({ length: 100 }, (_, n) => token(3 + n, n + " "));
  const started = Date.now();
  send(...burst.reverse());
  await page.getByRole("button", { name: /previous snapshot/i }).click();
  await expect(tree).not.toContainText("latest");
  await page.getByRole("button", { name: /next snapshot/i }).click();
  await expect(tree).toContainText("latest");
  await expect.poll(tokens).toBe(burst.reverse().map(t => t.text).join(""));
  expect(Date.now() - started).toBeLessThan(3000);
  expect(errors).toEqual([]);
});

test("trace virtualizes, filters, expands grouped tokens and follows the chat card", async ({ page }) => {
  const { send, errors } = await session(page);
  send(token(1, "Grouped "), token(2, "text"), call(3, "trace"), result(4, "trace"));
  const list = page.getByTestId("trace-list");
  const group = list.locator("[data-type=TOKEN]");
  await expect(group).toContainText("Streamed 2 tokens");
  await group.press("Enter");
  await expect(list.locator("pre")).toHaveText("Grouped text");
  await expect(page.locator("[data-token]")).toHaveAttribute("data-active", "true");
  await page.getByLabel("Event type").selectOption("TOOL_RESULT");
  await expect(group).toHaveCount(0);
  await page.getByLabel("Search trace").fill("returned_trace");
  await expect(list.locator("[data-type=TOOL_RESULT]")).toBeVisible();
  await page.getByLabel("Search trace").fill("no-match");
  await expect(list.locator("[data-type]")).toHaveCount(0);
  await page.locator("[data-call]").click();
  await expect(list.locator("[data-type=TOOL_CALL]")).toHaveAttribute("aria-current", "true");
  send(...Array.from({ length: 100 }, (_, n) => ({ type: "PING", challenge: "tick-" + n, seq: n + 5 })));
  await page.getByLabel("Search trace").fill("tick-99");
  await expect(list.locator("[data-type=PING]")).toContainText("tick-99");
  await page.getByLabel("Search trace").clear();
  await expect(list.locator("[data-type=TOOL_CALL]")).toBeVisible();
  expect(await list.locator("[data-type]").count()).toBeLessThan(60);
  expect(errors).toEqual([]);
});

for (const verdict of ["unexpected","ok"]) {
  test("delayed original after a replayed call with ACK verdict " + verdict, async ({page})=>{
    const {send,messages}=await session(page);
    let checks=0;
    await page.route("**/log",route=>{
      checks++;
      return route.fulfill({json:[{type:"TOOL_ACK",data:{call_id:"late"},verdict}]});
    });
    await expect.poll(()=>messages[0].some(m=>m.type==="RESUME"),{intervals:[30]}).toBe(true);
    send(call(1,"late"));
    const count=()=>messages[0].filter(m=>m.type==="TOOL_ACK").length;
    await expect.poll(count).toBe(1);
    await page.waitForTimeout(200);
    send(call(1,"late"),call(1,"late"));
    await expect.poll(()=>checks).toBe(1);
    await expect.poll(count).toBe(verdict==="ok"?1:2);
    send(result(2,"late"));
    await expect(page.locator("[data-call]")).toContainText("returned_late");
    expect(count()).toBe(verdict==="ok"?1:2);
  });
}

test("a new prompt gets a fresh sequence space while past turns remain inspectable", async ({page})=>{
  const {send,messages,errors}=await session(page);
  send(token(1,"Original"),call(2,"one"),result(3,"one"),{type:"STREAM_END",stream_id,seq:4});
  await expect(page.locator("[data-call]")).toContainText("returned_one");
  await page.getByTestId("trace-list").locator("[data-type=TOOL_RESULT]").click();
  await expect(page.locator("[data-call]")).toHaveAttribute("data-active","true");
  await page.locator("textarea").fill("Next turn");
  await page.locator("textarea").press("Enter");
  await expect.poll(()=>messages[0]).toContainEqual({type:"USER_MESSAGE",content:"Next turn"});
  send(token(1,"Fresh"),token(1,"Fresh"),{type:"STREAM_END",stream_id,seq:2});
  await expect(page.locator("[data-token]")).toHaveText(["Original","Fresh"]);
  await expect(page.locator("[data-type=TOOL_CALL]")).toHaveCount(0);
  await page.locator("[data-call]").click();
  await expect(page.locator("[data-type=TOOL_CALL]")).toHaveAttribute("aria-current","true");
  await page.getByRole("button",{name:/Return to live/}).click();
  await expect(page.locator("[data-type=TOOL_CALL]")).toHaveCount(0);
  expect(errors).toEqual([]);
});
