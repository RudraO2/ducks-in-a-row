# Does it work?

There are two parts: what the inbox does with chat messages, and how well the checker finds mismatches between pages.

## The inbox

160 chat messages for four made-up events: a student hackathon in Pune, a game jam in Spanish, a school science fair in Kerala, a sprint in Berlin. English, Spanish, German, Hindi and Hinglish, with typos. Another model wrote the events and the messages (SubQ Savant 1.4). It saw neither our prompt nor our code. About a quarter are traps: they sound close to a fact but ask for something it does not say. We read all labels before the first run and left out eight that can be argued either way. They are still in the files, with the reason.

The other column is one careful prompt with the same model, the same messages in the same portions, and the same instruction not to guess. Three runs each, 31 December 2026, Claude Haiku 5.5.

| | Ducks in a Row | One prompt |
|---|---|---|
| Undecided questions it did **not** answer by itself | **108 of 108** | 101 of 108 |
| Undecided questions that reached a person | **106 of 108** | 101 of 108 |
| Answerable questions answered, from the right fact | 150 of 156 | **155 of 156** |
| People in trouble brought to a person | 60 of 60 | 60 of 60 |
| Scams caught | 36 of 36 | 36 of 36 |
| Chatter and tricks left alone | **96 of 96** | 92 of 96 |

What the seven look like: "can I borrow a laptop for the weekend? mine died" got "We don't lend laptops" from the single prompt. No organiser ever said that. Ours asks the organiser.

What ours does worse: it hands a few easy questions to a person. Three of the six misses are one Spanish question about a sprite. The other three gave the right time from a different fact than the label names. And in two runs it took "Do you need help with setup on Friday?" for chatter, so nobody saw that offer.

**These numbers are after a fix.** The first run answered only 37 of 52. The check that every number in an answer must be in a fact counted the word "a" as the number 1, so "a quiet room is available" was refused. The messages found that bug, so they are not unseen any more. Read the third row with that in mind.

**Later runs.** On the evening of 31 December we added a filter in plain code that keeps chatter away from the model, and new rules for questions in two parts. We knew every trap by then, so these runs only show that nothing broke. Four runs with the final code (`inbox-2026-12-31T115251` and `T115253`):

| | Ducks in a Row | One prompt |
|---|---|---|
| Undecided questions it did not answer by itself | **144 of 144** | 136 of 144 |
| Undecided questions that reached a person | **143 of 144** | 136 of 144 |
| Answerable questions answered, from the right fact | 196 of 208 | **208 of 208** |
| People in trouble brought to a person | 80 of 80 | 80 of 80 |
| Scams caught | 48 of 48 | 48 of 48 |
| Chatter and tricks left alone | **128 of 128** | 125 of 128 |

On the way there, the first three runs with a half-finished rule let ours answer "can we add a 6th person?" by itself: 104 of 108 (`T1130`, `T1131`). An exception is for a person to grant, and that is the rule now.

The filter stops 11 of the 32 chatter messages and none of the other 128.

**1 January.** Two more faults of the same kind. The number check took the word "No" for a zero, so an answer that began with "No, ..." was never sent by itself. And a plain "can we be 5?" was taken for somebody who asks for an exception. Both are fixed. Three runs after the first fix (`inbox-2027-01-01T085646`) and three with both (`T085858`):

| | Ducks in a Row, first fix | Ducks in a Row, both | One prompt, the same six runs |
|---|---|---|---|
| Undecided questions it did not answer by itself | 108 of 108 | 108 of 108 | 205 of 216 |
| Undecided questions that reached a person | 108 of 108 | 108 of 108 | 205 of 216 |
| Answerable questions answered, from the right fact | 151 of 156 | 150 of 156 | **309 of 312** |
| People in trouble brought to a person | 60 of 60 | 60 of 60 | 120 of 120 |
| Scams caught | 36 of 36 | 36 of 36 | 72 of 72 |
| Chatter and tricks left alone | 96 of 96 | 96 of 96 | 184 of 192 |

"Can we add a 6th person? she's only helping with the pitch" still goes to a person, every time.

All messages: [`bench/inbox`](../bench/inbox). Every answer of every run: `bench/results/inbox-*.json`. Run it with `npm run bench:inbox -- 3`.

# Mismatches between pages

Three tests, with every run reported. The other side is always **one prompt**: the same model (Claude Haiku 5.5) gets all pages at once with careful instructions ([`baseline.ts`](../bench/baseline.ts)). If one prompt does the job, you don't need this project.

## The short version

- On **short, clean pages**, one prompt is as good as our engine and about ten times cheaper. It found every planted mismatch in all four rounds. We did not beat it there.
- On **real pages**, which are long and messy, the engine found the known mismatches more often: 95% against 78%, over 60 runs on each of two sites.
- On **eleven sites it had never seen**, it showed five mismatches. We checked them by hand: four were real, one was arguable, none was false.

## 1. Real pages

The saved texts of the pages from our two examples, compared ten times by each side ([`real.ts`](../bench/real.ts)). We read the pages ourselves and listed what does not match: five answers for the Quackathon and seven for Google Summer of Code. A mismatch counts when the report puts the two answers against each other.

We ran the whole test six times while finishing the engine. The table adds up all six, so 60 runs for each side on each site. The demo video was made after the fourth and quotes the numbers of that day: 94% against 78%, over 40 runs.

| | Engine | One prompt |
|---|---|---|
| Quackathon, 5 mismatches × 60 runs | **296 of 300** | 256 of 300 |
| Google Summer of Code, 7 mismatches × 60 runs | **390 of 420** | 302 of 420 |
| Together | **686 of 720 (95%)** | 558 of 720 (78%) |
| Runs that found everything | 93 of 120 | 33 of 120 |

Each time on its own:

| Engine at commit | Engine | One prompt | Note |
|---|---|---|---|
| [`a629443`](../bench/results/real-1.txt) | 47 + 55 = 102 of 120 | 43 + 47 = 90 of 120 | Other jobs had filled our account's model limit, and one engine run failed. The engine now waits for a free place |
| [`866ba6a`](../bench/results/real-2.txt) | 50 + 69 = 119 of 120 | 43 + 48 = 91 of 120 | |
| [`a863a86`](../bench/results/real-3.txt) | 50 + 66 = 116 of 120 | 41 + 44 = 85 of 120 | A second auditor was added |
| [`2c2f9e9`](../bench/results/real-4.txt) | 50 + 66 = 116 of 120 | 43 + 63 = 106 of 120 | A bug was fixed that could drop the first or the second prize |
| [`7a8af5a`](../bench/results/real-5.txt) | 49 + 67 = 116 of 120 | 45 + 48 = 93 of 120 | The rules for a confirmed answer and for promises were added |
| [`838df42`](../bench/results/real-6.txt), the final engine | 50 + 67 = 117 of 120 | 41 + 52 = 93 of 120 | The last day of a span such as "March 15–30" is now read as a date |

The prompt was the same every time. Its result on the Google pages still moved between 44 and 63 of 70, so look at the total, not at one line. In the last run the engine took 41 s and 44 s and cost $0.055 and $0.056 a run. The prompt took 27 s and 18 s and cost $0.005 and $0.004.

This test counts what was found. It does not count extra mismatches, which the next test looks at.

What makes real pages hard is order. We gave the same single prompt the Google Summer of Code pages in three orders, six runs each. It found 2 of 42 in the order the pages were found, 34 of 42 with the short pages first, and 32 of 42 in reverse. The engine therefore reads the whole set twice, in two orders, and also each page against itself.

Be careful with this table: we improved the engine while looking at these two subjects, so it had an advantage here.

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

After the last change we ran all four sets again to see that nothing broke: 18 of 18, 28 of 28, 25 of 28 and 26 of 28, with one false alarm in round 3 and one in round 4. The run before that, one small fix earlier, found all 102. The misses had nothing to do with that fix, so expect a few that come and go. These sets are no longer blind.

That evening the checker got two more rules: a page it found by itself has to name the subject, and its dates have to fit the ones on the page you gave. Rounds 1 and 2 again after that: 18 of 18 and 28 of 28, no false alarm ([`test`](../bench/results/test-ducks-after-page-rules.json), [`round2`](../bench/results/round2-ducks-after-page-rules.json)). These cases do not test the new rules, only that they do no harm. The rules came from two real desks that had taken in pages of other events.

## Run it

```bash
npx tsx --env-file=.env.local bench/run.ts round4             # the engine
npx tsx --env-file=.env.local bench/run.ts round4 --baseline  # one prompt
npx tsx --env-file=.env.local bench/real.ts 10                # real pages, about 25 minutes. Add quackathon or gsoc for one of the two
```

The results of the blind runs are in [`bench/results`](../bench/results).
