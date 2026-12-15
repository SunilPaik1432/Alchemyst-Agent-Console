# Checkpoint

Implemented session, validated ordering, DOM commit and ACK handling, stable chat, virtual trace, context diffs and history. README, DECISIONS, VERIFICATION, CI, normal screenshots and recording script are present. ASSIGNMENT.md matches the original README Git blob. Backend unchanged.

## Protocol verification, 16 December 2026

The original 4747 chaos window had 58 ok events, two PONG_TIMEOUT violations (empty and 0d6a2a57) and an unexpected ACK for tc_415eead1. Docker showed RESUME 47 against empty history. PING now runs in a dedicated socket worker before ordered processing. ACKs remain DOM-commit gated, with bounded deferral after a silence probe and cancellation on result, disconnect or turn change. Long server latency can still expose calls before waiter registration. See DECISIONS.md.

Targeted tests passed (14), then lint, typecheck, 20 unit tests, production build/start and 9 Playwright tests passed. Four additional worker-enabled chaos sessions on 4748 logged 34 ok and zero other verdicts. Screenshots refreshed. The 184.68-second video documents the earlier UI run and was not regenerated. No backend edits, push, submission or external CI run.

Production is on 3100. Both 4747 and 4748 were chaos servers during verification. The normal test used a temporary official normal container on 4749 with NORMAL_PORT=4749, since 4747 had an active client. The temporary container was stopped. For the default commands below, use normal on 4747 and chaos on 4748. Skip running services.

```sh
docker run -d --rm --name alchemyst-verification -p 127.0.0.1:4748:4747 alchemyst-agent-server --mode chaos
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
npm run e2e -- --reporter=list
```

To regenerate the video only, start npm run start -- --port 3100 if idle and run npm run record in another frontend terminal. This replaces the current MP4. See README for a clean installation.
