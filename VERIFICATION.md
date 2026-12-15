# Requirements and evidence

Run commands from frontend after following the [setup](README.md). The workflow in .github/workflows/verify.yml builds both official server modes from the unchanged source and runs the checks. The Docker server is single-client, so Playwright uses one worker.

| Requirement | Automated evidence | Check |
| --- | --- | --- |
| Strict wire validation and contiguous order | src/protocol.test.ts covers malformed fields, empty input, a singleton, reversed delivery, repeated values, gaps, commit limits and the backoff cap | npm test |
| Stable text and tool interrupts | e2e/fixtures.spec.ts checks identical bounding boxes and DOM identity, two pending cards, reversed results, individual ACKs within 2 seconds and exact text | npm run e2e -- fixtures |
| Recovery | The drop fixture checks the indicator within 500 ms, first reconnect delay, RESUME first at 4 with 7 buffered, replay deduplication and preserved cards | npm run e2e -- fixtures |
| ACK race | Two tests simulate delayed original delivery after a probe, and verify a single retry on rejection and none on acceptance | npm run e2e -- fixtures |
| Turn isolation | A second prompt restarts at 1, retains the old answer and supports navigating between archived and live traces | npm run e2e -- fixtures |
| Trace | src/trace/rows.test.ts plus the virtualized browser fixture check grouping, duration, expansion, text search, filtering, tool navigation and bounded DOM size with 100 heartbeat pairs | npm test and npm run e2e -- fixtures |
| Context | src/context/diff.test.ts checks nested changes, removals, prototype keys, arrays and 20,000 entries. Browser fixtures navigate 10,000 records during a reversed 100-token burst under 3 seconds | npm test and npm run e2e -- fixtures |
| Heartbeat | Malformed JSON and an invalid token leave room for a valid replacement. Empty and whitespace-bearing challenges are echoed exactly even across a gap | npm run e2e -- fixtures |
| Official normal | e2e/normal.spec.ts compares all 32 Q3 token payloads with the DOM, checks intermediate output, ACK deadline, diff, /log verdicts and heartbeat latency. Saves both screenshots | npm run e2e -- normal |
| Official chaos | e2e/chaos.spec.ts compares the greeting byte for byte, checks /log and inspects the first frame of each replacement socket. It closes the socket after the greeting if chaos has not already done so | npm run e2e -- chaos |
| Video | scripts/record.mjs labels the live server and controlled sections separately. Inspect playback and labels manually | npm run record |

## Final protocol checks, 16 December 2026

The reported 4747 window contained 58 ok events, PONG_TIMEOUT for the empty string and 0d6a2a57, and unexpected TOOL_ACK for tc_415eead1. The subsequent ACK for that ID was accepted. No log was reset. See DECISIONS.md for the timing and limitations.

On Node 26.15.0 the targeted session and protocol tests passed (14). ESLint, typecheck, all 20 Vitest tests, production build and all 9 Playwright tests passed. Playwright runs against the production build. The new session tests cover reset history below a committed cursor of 47, exact heartbeat replay, the delayed call, result cancellation and disconnect before commit.

Both running servers were chaos. The normal test used the same official image in normal mode on 4749 with NORMAL_PORT=4749. Its Q3 response matched 32 tokens, the ACK was observed in the same millisecond and PONG took 2 ms. The chaos greeting on 4748 logged a 4 ms PONG. Both Playwright log windows were clean. Page-level WebSocket routing and overrides use the inline transport fallback. No deadline or verdict assertions changed.

Four additional Chromium sessions used the production worker against official chaos on 4748. The log window starting at timestamp 1797375947004 contained 4 prompts, 16 RESUMEs, 6 ACKs and 8 PONGs. All 34 verdicts were ok.

| Prompt | Accepted ACKs | PONG latency in ms | Observation |
| --- | ---: | --- | --- |
| Analyze and compare | 2 | 3, 2 | First PONG during a deliberate 5.1 second page-thread stall |
| Show large database schema | 1 | 2, 6 | Second challenge empty |
| Summarize the Q3 financial report | 1 | 2, 2 | Second challenge empty |
| Compare datasets | 2 | 7, 3 | One disconnect and reconnect. Wire ACKs measured at 11 and 6 ms |

The first three sessions measured server verdicts only for ACKs. An ok verdict alone cannot establish the two-second bound because the server waits five seconds. These are observation windows, not claims that all scripts reached STREAM_END.

## Interpretation

The fixture measurements are functional bounds on this machine. They do not establish a universal frame rate. The original server can hold a tool invocation or end marker indefinitely, abort a running script on reconnect, and deliver a replay before installing the tool waiter. A preliminary recording run exposed two timeout violations during this race. The amended client checks rejection on delayed redelivery. The two verdict fixtures exercise both branches. Randomized tests cannot guarantee the same sequence of faults each run.

The chaos recording uses actual browser pixels. A synthetic fixture is necessary for overlapping calls and continued generation after a disconnect because neither is generated by this version of the official server. No backend files have been changed.


## Recorded run

[Open the 3 minute 5 second MP4](docs/chaos.mp4). The first two minutes use official chaos, including a 589 KiB schema snapshot at the start, reordered frames around 10 seconds and an empty heartbeat around 50 seconds. The controlled section starts at 2:00. Look for the mid-stream drop at 2:11, overlapping tools at 2:19, empty heartbeat at 2:36 and paged data at 2:42. The screen capture was decoded at six timestamps and both source labels were visually checked.

The normal test refreshed both PNGs. The MP4 is retained from the earlier run because the user-visible scenarios are unchanged. It documents five accepted tool acknowledgements and eight accepted heartbeats in its official segment. It predates the worker and does not verify the final transport timing.
