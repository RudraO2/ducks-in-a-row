# Does it work?

Three tests, with every run reported. The other side is always **one prompt**: the same model (Claude Haiku 5.5) gets all pages at once with careful instructions ([`baseline.ts`](../bench/baseline.ts)). If one prompt does the job, you don't need this project.

## The short version

- On **short, clean pages**, one prompt is as good as our engine and about ten times cheaper. It found every planted mismatch in all four rounds. We did not beat it there.
- On **real pages**, which are long and messy, the engine found the known mismatches more often: 116 of 120, against 85 of 120.
- On **eleven sites it had never seen**, it showed five mismatches. We checked them by hand: four were real, one was arguable, none was false.

## 1. Real pages

The saved texts of the pages from our two examples, compared ten times by each side ([`real.ts`](../bench/real.ts)). We read the pages ourselves and listed what does not match: five answers for the Quackathon and seven for Google Summer of Code. A mismatch counts when the report puts the two answers against each other.

| | Engine | One prompt |
|---|---|---|
| Quackathon, 5 mismatches × 10 runs | **50 of 50** | 41 of 50 |
| Google Summer of Code, 7 mismatches × 10 runs | **66 of 70** | 44 of 70 |
| Together | **116 of 120** | 85 of 120 |
| Runs that found everything | 16 of 20 | 4 of 20 |
| Median time | 41 s and 44 s | 27 s and 18 s |
| Cost of a run | $0.054 and $0.057 | $0.005 and $0.004 |

This test counts what was found. It does not count extra mismatches, which the next test looks at.

What makes real pages hard is order. We gave the same single prompt the Google Summer of Code pages in three orders, six runs each. It found 2 of 42 in the order the pages were found, 34 of 42 with the short pages first, and 32 of 42 in reverse. The engine therefore reads the whole set twice, in two orders, and also each page against itself.

Be careful with this table: we improved the engine while looking at these two subjects, so it had an advantage here. The table is the run on the final engine (`a863a86`). All four misses are the same one: when coding starts. Two earlier runs of the same test:

| Engine at commit | Engine | One prompt | Note |
|---|---|---|---|
| `a629443` | 47 of 50 and 55 of 70 | 43 of 50 and 47 of 70 | Other jobs had filled our account's model limit and one run failed. The engine now waits for a free place |
| `866ba6a` | 50 of 50 and 69 of 70 | 43 of 50 and 48 of 70 | Before the last change, which added a second auditor |

## 2. Sites it had never seen

On 31 December, after the last change to the comparing step, we ran the live agent once on eleven subjects it had never been run on: Fulbright, NeurIPS, DEF CON, DjangoCon Europe, ICPC, Erasmus Mundus, London Marathon, Smart India Hackathon, CAT, Global Hack Week and Advent of Code.

| Subject | What it showed | Our reading |
|---|---|---|
| NeurIPS 2026 | Sponsor applications close on 4 November (home page) or 16 November (dates page) | Real |
| Smart India Hackathon 2026 | Ideas close on 30 September "only" (guidelines PDF), 9 October (home page, extended), and 20 October or 2 November (problem list) | Real |
| ICPC | Nine regional championships (organiser) or eight (press release) | Real, small |
| London Marathon 2027 | Charity applications for Saturday "closed on 25 June" and, on the same page, "open to charities" | Real |
| London Marathon 2027 | "You can only take part on one day", next to a virtual run on the other day | Arguable. The first sentence means the race in London |
| The other seven | Nothing | We did not search them for mismatches it may have missed |

These pages may have been corrected since.

## 3. Four blind rounds on written pages

Each round has 20 invented subjects with three or four short pages. Another model, which had not seen our code, wrote the cases and the answer keys. Each side ran once on each round, and we did not look at a round before that run. After a round we improved the engine, so the next round got new cases.

| Round | Engine at commit | Found | False alarms | Right answer picked | Median time | Cost of 20 |
|---|---|---|---|---|---|---|
| 1 | `ea0a586` | 13 of 18 | 0 | 4 of 5 | 14.3 s | $0.107 |
| | one prompt | **18 of 18** | 0 | 5 of 5 | 2.9 s | $0.009 |
| 2 | `46a8e18` | 23 of 28 | 1 | 8 of 12 | 14.7 s | $0.139 |
| | one prompt | **28 of 28** | 0 | 12 of 12 | 3.6 s | $0.014 |
| 3 | `712e4fc` | 28 of 28 | 1 | 11 of 12 | 14.4 s | $0.167 |
| | one prompt | **28 of 28** | 0 | 12 of 12 | 3.7 s | $0.013 |
| 4 | `684f7ab` | 27 of 28 | 1 | 11 of 11 | 11.5 s | $0.189 |
| | one prompt | **28 of 28** | 0 | 11 of 11 | 4.2 s | $0.015 |

- Each case also has traps, which are pairs that look like a mismatch and are not. In rounds 1 and 3 the scorer counted 3 and 2 of them against the engine, and 4 and 0 against the prompt. Most of those in round 1 are correct findings whose quote also contains the trap.
- The false alarm in round 4 is a planted mismatch reported a second time with another quote.
- Round 1 is why the engine changed so much. We had built something slower, dearer and worse than one prompt.

After the last change we ran all four sets again to see that nothing broke: 17 of 18, 28 of 28, 27 of 28 and 28 of 28, with one false alarm (the repeated mismatch in round 4). Those are no longer blind.

## Run it

```bash
npx tsx --env-file=.env.local bench/run.ts round4             # the engine
npx tsx --env-file=.env.local bench/run.ts round4 --baseline  # one prompt
npx tsx --env-file=.env.local bench/real.ts 10                # real pages, about 25 minutes
```

The results of the blind runs are in [`bench/results`](../bench/results).
