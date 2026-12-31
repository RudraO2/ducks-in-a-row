# API

Bodies are JSON. The types are in [`src/shared/types.ts`](../src/shared/types.ts). Errors use the matching HTTP status and `{ "error": "plain words" }`.

| Method and path | Body | Returns |
|---|---|---|
| `POST /api/check` | `{ url?, pasted?, unplug?, from? }` | One `Progress` object per line, ending with `done` or `error` |
| `GET /api/report?id=` | | `Report` |
| `POST /api/recheck` | `{ id, sourceId? }` | The same stream. With `sourceId`, only that page is read again |
| `POST /api/fix` | `{ id, choices: { [questionId]: rowIndex } }` | `{ fixes: Fix[] }`, replacement text for each page |
| `POST /api/watch` | `{ id, every: "hour" \| "day" \| "off" }` | `{ report, key }`. A watch ends by itself after 30 days |
| `GET /api/calendar?id=` | | iCalendar feed. When a watched date moves, the event moves |
| `GET /api/feed?id=` | | Atom feed of changes |
| `GET /api/card?id=` | | The answer as a picture, 1200 by 630. Chat apps show it for a shared `/r/<id>` link |
| `POST /api/practice` | `{ id, page, field, value }` | Changes a practice page |
| `GET /practice/<id>/<page>` | | The practice pages `event`, `listing` and `slides` |
| `GET /api/tick` | | Runs the watched checks that are due. Needs `Authorization: Bearer <CRON_SECRET>` |
| `POST /api/mcp` | MCP, streamable HTTP | The tools `check_link` and `get_report` |

## Fields of a check

- `url`: the page to start from.
- `pasted`: messages that are not on a public page, as `[{ label, text, from }]`. `from` is `organiser` or `someone`.
- `unplug`: providers to switch off for this run, such as `["firecrawl"]`, to watch the failover work.
- `from`: the id of a report. Its link and messages are checked again from the start.

## Keys

- `x-produck-key`: a visitor's own Produck key. It is used for that request and never stored. Without it, checks count towards the shared daily limit.
- `x-report-key`: the `done` event of a check carries a `key`. Send it with `recheck` and `watch` to change that report. Without it you get a copy, so nobody can change a report that somebody else shared.

## Streams

`check` and `recheck` answer with `application/x-ndjson`. An empty line now and then keeps the connection open. The events are `start`, `say`, `subject`, `source`, `claims`, `call`, `question`, `done` and `error`.

```bash
curl -N https://ducks-in-a-row-five.vercel.app/api/check \
  -H 'content-type: application/json' \
  -d '{"url":"https://summerofcode.withgoogle.com/"}'
```
