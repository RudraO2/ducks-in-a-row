# Ducks in a Row

**Google's [Summer of Code timeline](https://developers.google.com/open-source/gsoc/timeline) has an AI summary at the top. Go by it and you apply three days after the deadline.** On 31 December 2026 the summary says 2 April. The timeline below it, and three other Google pages, say 30 March. Five more dates in that summary are off as well.

It is not only Google. This hackathon moved by a day, and its event page, its listing and its slides gave three different answers to "when do submissions close?" People kept asking in the chat which one is right. On 31 December the organisers confirmed it. With that message pasted in, the report went from [likely](https://ducks-in-a-row-five.vercel.app/r/quackathon-before) to [settled](https://ducks-in-a-row-five.vercel.app/r/quackathon).

Paste a link. Ducks in a Row finds the other places that state facts about the same thing, puts their exact words side by side, and tells you which answer to go with and why.

**Try it: [ducks-in-a-row-five.vercel.app](https://ducks-in-a-row-five.vercel.app)** · [the Google Summer of Code report](https://ducks-in-a-row-five.vercel.app/r/gsoc) · [the Quackathon report](https://ducks-in-a-row-five.vercel.app/r/quackathon)

![The report for the Quackathon. Each duck is a page, and pages with the same answer swim together.](docs/report.png)

Each page is a duck. Pages with the same answer swim in the same row, so you can see who disagrees before you read a word.

## What you get

**If you only want to know the date**
- The answer to go with, marked `settled`, `likely` or `unsettled`. When nobody has settled it, the report says so.
- The exact quote behind every answer, with a link to the page.
- What to do until it is settled, such as planning for the earlier deadline.
- A message to the organiser, ready to copy.
- A reply for the group chat where somebody asked, with the quote and the link. The link itself shows the answer in Discord and WhatsApp, before anyone opens it.
- A calendar you subscribe to once. When the date moves on a watched page, it moves in your calendar.

**If you run the page**
- Pick the right answer once and get the exact words to replace on every page.
- Check again after the fix and watch the ducks line up.

**If you are an agent**
- An MCP server at `/api/mcp` with the tools `check_link` and `get_report`. Ask it before you trust a date from a single page.

Announcements often live in Discord or WhatsApp, where no crawler can read them. Paste the message next to the link and it becomes a duck too.

No event at hand? The [practice pond](https://ducks-in-a-row-five.vercel.app) has three small pages that disagree. You can check them, fix them and check again in about a minute.

## How it uses Produck

Every outside service is reached through the [Produck](https://agentic.tryproduck.com) MCP router. The agent has four tools of its own: find a tool, use a tool, read a page, finish. The first is Produck's `search`, the second is `execute`. So it can look up a service nobody wired in. As a head start, it is told a few routes that are known to work.

```mermaid
flowchart LR
  you[Link and pasted message] --> scout[Scout agent]
  scout -- search --> produck[Produck MCP router]
  scout -- execute --> produck
  produck --> find[Web search: Tavily, Exa]
  produck --> read[Page reader: Firecrawl]
  scout --> pages[Texts of the pages]
  pages --> facts[Facts with exact quotes]
  pages --> clash[Two readings of all pages together]
  facts --> judge[Groups, second look, last check]
  clash --> judge
  judge --> rules[Plain rules pick an answer]
  rules --> report[Report, fixes, calendar, feed]
```

What happens when a provider lets us down ([`router.ts`](src/engine/router.ts)):

| Problem | What the router does |
|---|---|
| `402` out of credits | Stops using that provider for the run and moves to the next one |
| `401` not connected | Skips that route and looks for one that works without a login |
| `429`, `5xx`, time-out | Free routes get one more try. Paid routes do not, because Produck holds credits for each failed call |
| No route can read the page | Reads it directly, then tries a stored copy, and marks that copy as old |
| A read-only check | Any route that could change something is refused |

Every call lands in the report's **Check log**, failures included. The log also has a switch to unplug a provider and run the check again, so you can watch the failover on real pages.

## Why you can believe a mismatch

A false alarm about somebody's page is embarrassing for them and for you, so a mismatch has to survive several steps:

1. Every quote must be on the page, word for word. Code checks that, not the model.
2. Dates, amounts, durations and numbers are turned into values and compared by code. `8 PM IST` and `14:30 UTC` are the same moment.
3. A second look at the quotes tries to explain the difference away: another edition, another plan, a total and its part.
4. A last check reads the whole pages again and asks what stands around each quote.
5. An old stored copy can never start a disagreement.
6. The answer to go with comes from plain rules in [`verdict.ts`](src/engine/verdict.ts), so the report can always say why.

## Does it work?

The honest version, with all runs, is in [docs/BENCHMARK.md](docs/BENCHMARK.md).

| | Ducks in a Row | One prompt, same model |
|---|---|---|
| Known mismatches on two real, messy sites, 50 runs on each | **569 of 600 (95%)** | 465 of 600 (78%) |
| Planted mismatches on short, clean pages, last of four blind rounds | 27 of 28 | **28 of 28** |
| Eleven real sites it had never seen | 5 shown: 4 real, 1 arguable, 0 false | not run |

On short clean pages a single prompt does the job, and costs a tenth. The work goes into finding the pages, and into real pages, where menus run into dates and the odd one out is a single line. We tuned the engine on the two sites in the first row, so read that number with care.

## Run it yourself

You need Node 22, a [Produck key](https://agentic.tryproduck.com/dashboard/api-keys) and an [Anthropic key](https://platform.claude.com). The model is Claude Haiku 5.5, and a check costs five to six cents.

```bash
npm install && npm --prefix web install
cp .env.example .env.local        # add the two keys
npm --prefix web run build
npm run dev                       # http://localhost:8787
```

From the command line, where the exit code is 1 when something does not match:

```bash
npm run check -- https://summerofcode.withgoogle.com/
npm run check -- https://summerofcode.withgoogle.com/ --unplug=firecrawl
```

Tests need no keys: `npm test`.

To host it, import the repo into Vercel, connect a Blob store and set the variables from [`.env.example`](.env.example). For hourly watches, add the secret `CRON_SECRET` and the variable `SITE` to the GitHub repo, and [`tick.yml`](.github/workflows/tick.yml) does the rest.

## Limits

- A check of a real site takes about a minute. Results appear as they are found.
- Pages behind a login cannot be read. Paste their text.
- It compares what pages say. It cannot know what an organiser has decided and not written down.
- The shared demo has a daily limit. With your own Produck key, which is used for that request and never stored, the limit does not apply.

## Where things are

| | |
|---|---|
| [`src/engine`](src/engine) | The scout, the router, reading, comparing, the rules |
| [`src/server`](src/server) | API, MCP server, watches, calendar, practice pages |
| [`web`](web) | The pond |
| [`bench`](bench) | Test cases, scoring and results |
| [`docs/API.md`](docs/API.md) | Every endpoint |

Built by [RudraO2](https://github.com/RudraO2) for the Quackathon, 30 December 2026 to 1 January 2027. MIT licence.
