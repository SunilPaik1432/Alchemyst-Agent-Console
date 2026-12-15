# Alchemyst Agent Console

A strict TypeScript session store validates WebSocket frames and projects a contiguous event prefix into chat, trace and context views. React reports the committed sequence from a layout effect, which releases tool acknowledgements and determines where recovery starts. The virtualized trace and paged JSON inspector share the same turn history.

[Watch the labeled recording](docs/chaos.mp4) · [Original assignment](ASSIGNMENT.md) · [Engineering decisions](DECISIONS.md) · [Verification checklist](VERIFICATION.md)

## Run locally

Use Node 24, npm and Docker. The server supports one active client. Close other console tabs before testing. Skip the first two commands if the official backend is already running on 4747.

```sh
docker build -t agent-server ./agent-server
docker run -d --rm --name agent-normal -p 127.0.0.1:4747:4747 agent-server
cd frontend
npm install
npm run build
npm run start
```

Open [the console](http://localhost:3000). No environment variables are required. Try **Summarize the Q3 report** for a tool and context diff, **Compare datasets** for sequential calls or **Explore the database schema** for a large snapshot. Enter sends a prompt and Shift+Enter adds a line.

Select a tool card to locate its invocation. Select a trace row to inspect its payload and highlight its chat segment, card or response header. Select a snapshot row and switch to Context to inspect that version. Use the slider or arrow buttons to move through versions for the selected context. Live follows new snapshots. The header icon collapses the inspector. Selecting an older chat turn opens its archived trace.

## Data flow

```mermaid
flowchart LR
    S[Official socket] --> V[JSON and Zod validation]
    V -->|fresh PING| P[Immediate PONG]
    V --> M[Sequence map]
    M -->|contiguous prefix| R[Turn reducer]
    R --> C[Stable chat parts]
    R --> T[Virtual trace]
    R --> J[Paged context diff]
    C --> L[React layout effect]
    L --> W[Committed watermark]
    L --> A[Tool acknowledgements]
    W -->|RESUME| S
    A --> S
    P --> S
```

## Connection and response states

```mermaid
stateDiagram-v2
    [*] --> Connecting
    Connecting --> Connected: open
    Connecting --> Backoff: failed
    Connected --> Streaming: USER_MESSAGE resets turn
    Streaming --> Waiting: TOOL_CALL
    Waiting --> Waiting: more pending calls
    Waiting --> Streaming: last TOOL_RESULT
    Streaming --> Connected: STREAM_END
    Connected --> Backoff: drop
    Waiting --> Backoff: drop
    Streaming --> Backoff: drop
    Backoff --> Resuming: reopen after 0.5 to 10 seconds
    Backoff --> Backoff: failed attempt
    Resuming --> Recovered: send RESUME first
    Recovered --> Waiting: replay pending tool
    Recovered --> Streaming: replay tokens
    Recovered --> Connected: STREAM_END
    Recovered --> Streaming: new prompt after interruption
```

The socket and response have independent lifetimes. During backoff the current DOM remains readable. A silence probe can replay held events on the current connection. The server has no replay-complete event. Opening another socket cancels its script, so only generated history is recoverable. The console leaves interrupted turns visible and never silently repeats a prompt.

## Verify and record

From the repository root start a second instance of the same image. If 4747 already runs chaos mode, use a normal instance there for the full suite.

```sh
docker run -d --rm --name agent-chaos -p 127.0.0.1:4748:4747 agent-server --mode chaos
cd frontend
npx playwright install chromium
npm run lint
npm run typecheck
npm test
npm run build
npm run e2e -- --reporter=list
```

Playwright starts or reuses the production app on 3100. For isolated browser tests use `npm run e2e -- fixtures`. For interactive chaos testing visit [the chaos console](http://localhost:3000/?port=4748) with npm start running. Inspect the [normal log](http://localhost:4747/log) and [chaos log](http://localhost:4748/log). Tests take a log offset so earlier sessions remain available.

To record, close the chaos tab and run `npm run start -- --port 3100` if that port is idle. In another terminal under frontend run `npm run record`. This writes **docs/chaos.mp4** using Chromium screen captures and a VP9 MP4 encoder. The first two minutes exercise the official randomized chaos server. The labeled fixture section demonstrates uninterrupted replay, simultaneous tool calls, an empty heartbeat and large history snapshots on the same production UI. The official script serializes calls and cancels future generation on reconnect. The fixture section is separate evidence for those behaviors.

## Normal mode

The Q3 report shows the tool interruption and linked trace rows.

![Q3 response with lookup_metric and trace](docs/normal.png)

The second report snapshot shows the changes since the first.

![Context history and highlighted diff](docs/context.png)
