# API

## The control room

The types are in [`src/shared/room.ts`](../src/shared/room.ts). A crew member sends the key from the invite link as `x-room-key`.

| Method and path | Body | Returns |
|---|---|---|
| `POST /api/room/new` | `{ practice?, link?, title?, pasted? }` | One `RoomEvent` per line, ending with `done` (`room`, `key`) or `error` |
| `GET /api/room?id=` | | `{ room, me }`. Crew only |
| `POST /api/room/do` | `{ id, do: "set-fact", … }`, see `Action` | The same stream. Crew only. Living documents are `add-doc` (`url`), `read-docs` and `remove-doc` (`docId`). In your own words: `tell` (`text`) gives an order, `order` (`orderId`, `to`: `go` or `drop`, `skip`) runs the parts you did not untick. In the chats: `reply` (`messageId`, `text`, `keep`), `accept` (`cardId`), `follow` (`followId`, `to`), `ours` (`from`, `who`, `yes`). Votes: `ask-all` (`question`, `options`, `minutes`, `channelIds`, `factId`) and `vote` (`voteId`, `to`: `close`, `retry`, `settle`, `drop` or `pasted`, `option`). `recap` drafts the day for people who missed it |
| `GET /api/room/phone?id=` | | `Phone`: your own WhatsApp, with the line that starts the program, the code to scan and your groups. Every crew member sees only their own |
| `POST /api/room/phone` | `{ id, press }`, see `PhonePress` | The same. `press` switches a group on or off, pauses, refreshes the list or unlinks. The program does it within seconds |
| `GET /api/event?id=` | | `EventPage`, only what everybody may see |
| `POST /api/event/ask` | `{ id, text, who? }` | `{ answer?, basis?, waiting }` |
| `POST /api/event/vote` | `{ id, voteId, option, voter }` | The counted vote. `voter` is a random word the browser keeps. Voting again changes the vote |
| `POST /api/event/join` | `{ id, name, email, team? }` | `{ state: "in" \| "waiting" }` |
| `GET /api/event/calendar?id=` | | iCalendar feed that follows the facts |
| `GET /api/event/card?id=` | | Picture for link previews |
| `GET /api/push/key`, `POST /api/push/subscribe` | `{ id, subscription }` | Web push. Subscribing is for the crew |
| `POST /api/push/send` | `{ id, cardId, permit }` | The "Send it" button of a notification. The permit belongs to one member and to exactly the answer that was shown. If anything changed since, nothing is sent |
| `POST /api/helper` | Results, new messages and votes, see `Poll`, or what the program shows, see `Shown` | Jobs for the WhatsApp program in [`helper`](../helper). Needs its key as `x-helper-key` |
| `POST /api/telegram` | Telegram update | Needs the secret header that `npm run bots` sets |
| `POST /api/discord` | Discord interaction | Needs Discord's signature |

## The checker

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
| `GET /api/tick` | | Sends due reminders, reads the channels, continues plans that were cut off, runs watched checks. Needs `Authorization: Bearer <CRON_SECRET>` |
| `POST /api/mcp` | MCP, streamable HTTP | `check_link`, `get_report`, `event_facts`, `ask_event`, and for the crew `prepare_change` |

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
