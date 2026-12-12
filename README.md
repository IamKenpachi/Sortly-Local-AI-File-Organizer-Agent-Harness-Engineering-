# Sortly — Local AI File Organizer (Agent Harness Engineering)

A lightweight, local-first AI file organizer built with Node.js and the `@openworkerai/harness-sdk` to demonstrate practical **agent harness engineering**: wrapping an LLM tool loop with strict filesystem confinement, API-key redaction, human-in-the-loop (HITL) approval gates, and deterministic recovery.

---

## Architecture

```mermaid
flowchart LR
    UI["Web UI (SSE + Approval Cards)"] -->|"POST /api/organize"| Server["Node.js Server (server.mjs)"]
    Server -->|"1. Flatten nested folders"| Pre["Pre-scan for API keys (privacy.mjs)"]
    Pre -->|"2. Start OpenWorker session"| Harness["OpenWorker Harness Loop"]
    Harness -->|"Tools wrapped in safe()"| Tools["Confined File Tools (src/safety.mjs)"]
    Tools -->|"move_confidential_file"| Gate{"HITL Approval Gate"}
    Gate -->|"Approve / Deny via /api/approval"| Harness
    Harness -->|"3. Post-run audit"| Fallback["Fallback Categorizer"]
    Fallback -->|"Done + Preferences saved"| UI
```

---

## Harness Engineering Highlights

- **Human-in-the-Loop (HITL) Approval Gating:** Configures OpenWorker with `approvals: { mode: 'only', tools: ['move_confidential_file'] }`. When the agent attempts to move a sensitive file into `Confidential/`, execution pauses via SDK interruption, streams an approval card to the browser over SSE, and resumes only after `session.respond(...)`.
- **Defense-in-Depth Secret Protection (`privacy.mjs`):**
  - Pre-scans files in the target folder before the agent reads them, using a streaming 4 KiB overlapping window for files larger than 64 KiB.
  - Blocks content reads on `.env` and `.key` filenames completely.
  - Redacts detected credential patterns (`sk-`, `AIza`, `AKIA`, `ghp_`, `Bearer`, labeled secrets) before returning text to the model, and instructs the agent to treat file contents strictly as untrusted data.
- **Filesystem Confinement & Atomic Moves (`src/safety.mjs`):** Enforces `realpath` boundary checks, rejects `..` traversal, absolute paths, drive prefixes, backslashes, and symbolic links, and moves files via `link` + `unlink` so existing files are never overwritten.
- **Deterministic Tool Versioning & Non-Throwing Wrappers:** Computes a SHA-256 hash over tool schemas and agent options at startup so OpenWorker state stays consistent across edits, and wraps every tool callback with `safe()` so errors return structured `{ ok: false, error }` payloads instead of crashing the run.
- **Fallback Completion & Persistent Memory (`preferences.mjs`):** Automatically classifies any remaining non-confidential root files if the agent stops early, and atomically persists the user's preferred grouping mode (`by_type`, `by_topic`, `balanced`) across sessions.

---

## Project Structure

| Path | Responsibility |
| --- | --- |
| `server.mjs` | HTTP server, SSE streaming, `.env` loader, OpenWorker harness lifecycle, and fallback completion |
| `src/safety.mjs` | Path confinement (`scopedPath`), non-overwriting confidential move guards (`moveConfinedFile`), `safe` wrapper, and `fallbackCategory` |
| `privacy.mjs` | API-key pattern detection, chunked stream scanning, `.env`/`.key` blocking, and redaction |
| `preferences.mjs` | Atomic JSON persistence for grouping preferences |
| `public/` | Zero-dependency vanilla HTML/CSS/JS frontend with live tool timeline and approval cards |
| `scripts/seed-demo.mjs` | Generates a disposable `demo-workspace/` folder with sample files and mock secrets for testing |
| `test/` | Node built-in test runner suites (`privacy.test.mjs`, `safety.test.mjs`) |

---

## Quickstart

### Prerequisites
- Node.js `>=20`
- An OpenAI API key (or an OpenAI-compatible endpoint)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` and set your API key:
```bash
cp .env.example .env
```

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | Yes | — | API key used by the OpenWorker OpenAI provider |
| `OPENWORKER_MODEL` | No | `gpt-4o-mini` | Model identifier passed to OpenWorker |
| `OPENAI_BASE_URL` | No | — | Optional OpenAI-compatible base URL |
| `OPENWORKER_STATE_DIR` | No | `~/.openworker/sortly-state` | Local OpenWorker agent/tool definition store |
| `HOST` / `PORT` | No | `127.0.0.1` / `4000` | Local HTTP bind address and port |

### 3. Seed a safe demo folder and start the server
```bash
npm run seed-demo
npm start
```
Open `http://127.0.0.1:4000`, keep `demo-workspace/` selected, choose a grouping style, and click **Organize folder**.

### 4. Run unit tests
```bash
npm test
```

---

## Demo Preview

### 1. Workspace Selection & Grouping Preferences
![Sortly organizer UI showing folder selection and saved grouping preference](docs/sortly-overview.png)

### 2. Live Activity Feed & API-Key Pre-Scan
![Sortly live activity feed showing API-key scan detection and streaming OpenWorker tool calls](docs/sortly-live-activity.png)

---

## Acknowledgments

Originally inspired by the **Agent Harness Engineering** short course on [DeepLearning.AI](https://www.deeplearning.ai/courses/agent-harness-engineering), then refactored and hardened with extracted confinement unit tests, local `.env` configuration, CI checks, and an automated demo seeder.

## License

[MIT](LICENSE)
