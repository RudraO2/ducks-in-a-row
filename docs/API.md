# API

All bodies are JSON. Types are in `src/shared/types.ts`.

| Method and path | Body | Returns |
|---|---|---|
| `POST /api/check` | `{ url?, pasted?: [{ label, text }], unplug?: string[] }` | One `Progress` object per line (`application/x-ndjson`), ending with `done` or `error` |
| `GET /api/report?id=` | | `Report` |
| `POST /api/recheck` | `{ id, sourceId? }` | Same stream as `check`. With `sourceId`, reads only that page again |
| `POST /api/fix` | `{ id, choices: { [questionId]: rowIndex } }` | `{ fixes: Fix[] }` |
| `POST /api/watch` | `{ id, every: "hour" \| "day" \| "off" }` | `Report` |
| `GET /api/calendar?id=` | | iCalendar feed. Subscribe once and the date moves when the organiser moves it |
| `GET /api/feed?id=` | | Atom feed of changes |
| `POST /api/mcp` | MCP, streamable HTTP | Tools `check_link` and `get_report` for other agents |

`unplug` names providers to switch off for that run, for example `["firecrawl"]`, to see the failover work.

Errors use the matching HTTP status and `{ "error": "plain words" }`.
