# Engineering decisions

## Ordering and scope

The transport owns a per-turn Inbox. Incoming text must parse as JSON and match one of seven strict Zod objects. Sequence numbers must be positive safe integers. JSON parsing establishes that nested payloads are JSON values, so the validator checks their object boundary without cloning the entire tree.

A Map keyed by sequence number stores only gaps and the frames behind them. On insertion we reject any key already buffered or at or below the applied prefix. Then we repeatedly remove applied + 1 until it is missing. Expected insertion and lookup are constant time. Each frame leaves the queue once. Space grows with the unresolved gap. A malformed event never advances either cursor. A production service would need a bounded replay window and an explicit resync response for permanently missing frames.

The official server resets history to zero on every user message. The UI archives the current turn and starts a fresh Inbox when it sends the next prompt. A turn ID scopes React keys and guards stale commits. A real service should include a session and turn ID in every envelope, since an in-flight heartbeat from an earlier turn is otherwise ambiguous.

## Stable streaming and tool cards

The Session class owns network side effects outside React. useSyncExternalStore publishes coherent immutable views. A pure reducer replaces the active text segment only while the same stream continues. A call appends a new part. Its result replaces just the matching card by call ID, even if results return in reverse order. Subsequent tokens form another part. The chat and trace have different boundaries because heartbeats split trace groups but should never introduce paragraph breaks.

Memoized parts keep their first sequence as a key. Pre-wrapped text preserves whitespace, a stable scrollbar gutter prevents width changes, and bounded code panes contain large results. New cards appear below completed text. Auto-follow pauses when the reader scrolls up. The trace measures only visible rows plus overscan. Snapshot diffs compare own keys, treat array positions as keys and walk equality iteratively. Paging limits the DOM to 40 siblings per open branch. Parsing, first full-content search and equality checks still cost CPU proportional to payload size.

## Recovery and acknowledgement races

Received frames may still be behind a gap. Applied frames can still be waiting for React. A layout effect commits the prefix from the rendered turn and flushes pending card acknowledgements. This is a DOM commit boundary, independent of browser paint and of whether a virtualized row is onscreen. On a drop we retain cards, buffered frames and DOM nodes, but discard ACK state because the official server clears its waiters. The first write on a replacement connection is RESUME at the committed watermark. Replayed applied frames are harmless. A short stability timer keeps repeated immediate failures on exponential backoff. A replaced tab yields to the new client.

### Heartbeat delivery

The official server puts PING in history and calls rawSend directly. Chaos can empty the challenge but does not reorder or latency-inject this send. The three-second timeout callback does no enforcement. The next 12-second tick logs a missing reply. We still target the required three seconds.

The original 4747 log starts with RESUME 47 and Docker reports zero replayed events. A fresh server starts at sequence 1. With no intervening prompt, the client considered both new PINGs already applied. This explains both misses, including the nonempty challenge. A dedicated worker now validates incoming frames and echoes exact strings before forwarding to the UI. Its per-connection, per-turn PING map ignores exact replays independently of the ordered cursor. The same handler runs inline when workers are unavailable, where a blocked page can still delay replies. A frozen browser or network outage can delay either transport. The wire lacks a history generation ID, so an unseen historical heartbeat can still look live on reconnect.

### Tool acknowledgement timing

On 4747, tc_415eead1 was rejected 16 ms after RESUME and accepted 2,866 ms after rejection. sendMessage records history before simulated latency, but the script registers its waiter only after sendMessage resolves. RESUME bypasses latency. A shuffled call can instead be held indefinitely with an active waiter. Neither history nor /log exposes waiter readiness.

We probe after 2.8 seconds of silence, leaving time before the server's five-second timeout. A call arriving within 300 ms of the probe can wait until 1.6 seconds from first receipt, leaving 400 ms of the two-second client budget. A call behind a gap requests missing history immediately. Timers never bypass the layout commit. A result, turn change or disconnect cancels pending work. Duplicate delivery at least 100 ms after sending can trigger one diagnostic /log check. Only an explicit rejection and the same still-pending call allow one retry.

This reduces the race without guaranteeing acceptance. No client can both send within two seconds of first receipt and wait for a waiter installed later than that. A delayed commit, missing sequence, suspended tab or failed send can also miss the deadline. The server should register before publication and support idempotent ACKs with receipts and outstanding-call state.

A new connection aborts the official script and clears its waiters. RESUME only replays generated history. The console exposes the interrupted prefix and allows another prompt if no end arrives. Automatically resubmitting could repeat side effects. The server also awaits each tool result before issuing the next call. The controlled fixture demonstrates continued generation and overlapping calls. A server-side durable execution ID, replay-complete marker and independent generator would make these scenarios possible on real reconnects.

## Scaling

For 50 simultaneous agents I would partition by session and stream, subscribe each viewport to its own slices, and multiplex heartbeats and flow control. A worker could validate and index large frames. A frame-budgeted scheduler would prioritize visible streams and committed tool cards over background histories. Per-stream lag, queue depth and ACK latency would expose overload.

For 100× longer outputs I would replace copied event arrays and growing strings with immutable chunks and a small mutable tail behind the store. Persist closed chunks and checkpoints in IndexedDB, virtualize paragraphs around a scroll anchor, index search off-thread and evict cold snapshot trees. Commit only prefixes whose durable representation and visible projection agree. The current session lives in memory and does not survive a page reload.


