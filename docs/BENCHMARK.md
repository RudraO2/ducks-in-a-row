# Does it work?

There are three parts: going back after a rule changes, what the inbox does with new messages, and how well the checker finds mismatches between pages. The other side is always one careful prompt with the same model (Claude Haiku 5.5). If that does the job, nobody needs this project.

| | Ducks in a Row | One prompt |
|---|---|---|
| Going back: answers that had turned around and are right again, last blind round | **144 of 144** | 138 of 144 |
| Inbox: undecided questions it did not answer by itself | **108 of 108** | 103 of 108 |
| Real pages: known mismatches found | **686 of 720** | 558 of 720 |

The one prompt is as good or better at some things: answering the easy questions in the inbox (153 of 156, ours 152), leaving alone what is still true (all 768 over eight rounds, ours 757), telling everybody who had heard the opposite (all 1,152, ours 1,135), and finding mismatches on short, clean pages. Every run is below, also the bad ones.

## Going back

A rule changes. Which of the old messages are wrong now, what should they say, and who has to hear of it?

The test has 36 made-up communities: hackathons, a surf camp, a repair café, a choir weekend, a chess club. Each has 28 old messages and six rules, and then four of the rules change. 12 of the 28 answers have turned around, so a no is a yes now or the other way round. 8 more hold an old value. 8 are still right, and they are hard on purpose: "4 judges" when the limit of 4 moves, what was true last year, a yes that stays a yes. The chats are in fifteen languages: English, Hindi and Hinglish, Spanish, Portuguese, French, German, Italian, Dutch, Danish, Swedish, Polish, Turkish, Arabic, Indonesian and Malay.

Another model (GPT-6.3 Astra) wrote the messages and the answer key. It saw neither our prompt nor our code. We asked it to say a value the way people do, in other words or only between the lines. Of the 720 messages that went wrong, 154 hold a number of the old rule in digits, and **4 hold the old value word for word**.

Three ways to repair them:

- **Ours**, from the new value as it was typed to the plan that waits for a yes.
- **One prompt**: the same model (Claude Haiku 5.5) gets every rule with its old and new value and the messages with their questions, 14 at a time, and careful instructions. It was written once, before the first run, and never changed. You find it in [`back.ts`](../bench/back.ts).
- **Find and replace**: the old value out, the new value in.

A bigger model (Claude Sonnet 5.6) grades the new words. It is not told who wrote them.

### The last round

Four communities that nobody had read, run three times. Chats in Hindi, Hinglish, Arabic, Turkish, Swedish and English.

| | Ducks in a Row | One prompt | Find and replace |
|---|---|---|---|
| The answer had turned around, and the new words are right | **144 of 144** | 138 of 144 | 0 of 48 |
| Another old value in it, and the new words are right | **96 of 96** | 94 of 96 | 0 of 32 |
| Still true, and left alone | 94 of 96 | **96 of 96** | 32 of 32 |
| Told whoever had heard the opposite | 144 of 144 | 144 of 144 | 0 of 48 |
| Nobody else was told | **130 of 132** | 104 of 132 | 44 of 44 |
| New words that are wrong | **2 of 242** | 6 of 240 | 0 of 0 |
| New words in another language | **0 of 242** | 8 of 240 | 0 of 0 |

The first two lines only count an answer that is in the language of the old one. The facts alone were right on both sides here: all eight answers the prompt loses in these two lines came in the wrong language, most of them Turkish words for somebody who had asked in English. The grader counted six of them as wrong words too.

"Nobody else was told" needs a word of explanation. The 28 replies the prompt would send go to people who were given an old room, time, price or limit, while their answer still points the same way. You can argue that they should hear of it too. Ours corrects what they were told and leaves the rest to the news, because fifty people who once asked for the deadline would be fifty pings.

What ours got wrong, all of it: two messages that were still true. A dog may still not run loose on the walk, and a team may still make its own music at the jam. Ours changed both answers and told both people.

### Every round

After each round we looked at the misses, changed the code and ordered new communities. So every line is a first look at messages nobody had read, and the communities are not blind afterwards. The code is the version that ran. Ours stands first, the one prompt second. Round 1 ran once, the others three times.

| Round | Communities | Code and results | Turned around, now right | Other old values, now right | Still true, left alone | Told | Nobody else told |
|---|---|---|---|---|---|---|---|
| 1 | 1 to 4 | [`df65bd9`](../bench/results/back-2027-01-01T090925.json) | 27 / **44** of 48 | 25 / **31** of 32 | 25 / **32** of 32 | 35 / **48** of 48 | 36 / **37** of 46 |
| 2 | 5 to 8 | [`427a9ee`](../bench/results/back-2027-01-01T092122.json) | 132 / **138** of 144 | 91 / **96** of 96 | 93 / **96** of 96 | 144 / 144 of 144 | **138** / 116 of 138 |
| 3 | 9 to 12 | [`7d1ec12`](../bench/results/back-2027-01-01T092554.json) | 134 / 134 of 144 | **96** / 94 of 96 | 96 / 96 of 96 | 137 / **144** of 144 | **141** / 135 of 141 |
| 4 | 13 to 16 | [`102491d`](../bench/results/back-2027-01-01T093212.json) | **136** / 117 of 144 | **96** / 92 of 96 | 93 / **96** of 96 | 143 / **144** of 144 | **132** / 99 of 132 |
| 5 | 17 to 20 | [`d95b6d1`](../bench/results/back-2027-01-01T093954.json) | **143** / 128 of 144 | **95** / 91 of 96 | 95 / **96** of 96 | 144 / 144 of 144 | **144** / 106 of 144 |
| 6 | 21 to 24 | [`18a271e`](../bench/results/back-2027-01-01T095359.json) | **141** / 136 of 144 | 96 / 96 of 96 | 96 / 96 of 96 | 135 / **144** of 144 | **138** / 109 of 138 |
| 7 | 25 to 28 | [`1f4bc8a`](../bench/results/back-2027-01-01T095958.json) | 134 / **137** of 144 | 96 / 96 of 96 | 96 / 96 of 96 | 144 / 144 of 144 | **141** / 105 of 141 |
| 8 | 29 to 32 | [`bbf532d`](../bench/results/back-2027-01-01T100812.json) | **144** / 132 of 144 | **93** / 89 of 96 | 94 / **96** of 96 | 144 / 144 of 144 | **143** / 107 of 144 |
| 9 | 33 to 36 | [`a90cb3f`](../bench/results/back-2027-01-01T103602.json) | **144** / 138 of 144 | **96** / 94 of 96 | 94 / **96** of 96 | 144 / 144 of 144 | **130** / 104 of 132 |
| | **2 to 9 together** | | **1108** / 1060 of 1152 | **759** / 748 of 768 | 757 / **768** of 768 | 1135 / **1152** of 1152 | **1107** / 881 of 1110 |

On the facts alone the two are about even. In rounds 2 to 9 ours had wrong words in the right language in 34 of 1,920 answers, the prompt in 24. What separates them is the language of the answer (19 in the wrong one against 87) and who is disturbed (3 people against 229).

What each round showed us:

1. We had built something worse than one prompt. It only looked at messages in which it had noted a rule, so an answer that merely followed from one stayed wrong. Now it reads what it said again, next to the question.
2. Raw data could get into a chat, and "last summer it was 320" was changed as well.
3. The Spanish "no" in the middle of a sentence was read as the number zero, and a wrong yes could stay on top with the news below it.
4. An answer came back in the language of its neighbour. The grader forgave that, and it happened to the other side more often. Now code points it out, and the test counts it.
5. A rule that said "noon", "18.00" or "half an hour" made right answers look invented.
6. The sixth person in one channel was not told, because five replies were the limit, and the plan kept quiet about it. Now it is twelve, and the plan says how many are left.
7. Right answers in Danish and Spanish were thrown away as "another language", and the bare rule went out in English. In this round the one prompt was better at the turned answers.
8. Nothing new in the answers. But then another model reviewed the code around them and found faults this test cannot see. A retry could send a change nobody had agreed to. Two retries at the same moment sent everything twice. A retry of an older change could put an old answer back over a newer one. A reply meant for one person could end up in front of everybody. Of several people who shared one answer, only the first was told. An old time in the question let the old time through in the answer. There were ten, each has a test now, and all are fixed.
9. This round ran on the code with those repairs.

Round 7 also showed that we had counted languages unfairly. The single prompt was charged with 14 switches, and 3 were real. Since then the bigger model names the language of every text on its own, and all older files were counted again.

With the code of round 9, the 32 older communities once more, only our side: 381 of 384 turned answers right, 251 of 256 other ones, 254 of 256 left alone, 382 of 384 told, 368 of 372 left in peace. These are not blind any more.

### What it costs

For one change in one community, on average: ours 8.9 calls, $0.0048 and 19.9 seconds, 22.2 at the slowest. The prompt 2 calls, $0.0027 and 11.4 seconds, 16.7 at the slowest. Ours also reads the new values and writes the news. The seconds include a first look at the 28 messages, which in the product happens when they are sent.

### What this does not show

- Real chats have more plain messages than ours, and for those find and replace is less hopeless.
- The grader is a model. It called "yes, we can give you 3 passes per film" wrong, because the rule says up to 4.
- We improved our side between the rounds and left the prompt as it was. Somebody who works on the prompt for a day will get more out of it.
- Four communities a round are few. Ours was at 134 of 144 in one round and at 144 in the next.

Messages: [`bench/back`](../bench/back). Every answer of every run, with the grade: `bench/results/back-*.json`, among them the runs while we were working. Run it with `npm run bench:back -- 3 33 34 35 36`.

## The inbox

160 chat messages for four made-up events: a student hackathon in Pune, a game jam in Spanish, a school science fair in Kerala, a sprint in Berlin. English, Spanish, German, Hindi and Hinglish, with typos. Another model wrote the events and the messages (SubQ Savant 1.4). It saw neither our prompt nor our code. About a quarter are traps: they sound close to a fact but ask for something it does not say. We read all labels before the first run and left out eight that can be argued either way. They are still in the files, with the reason.

The other column is one careful prompt with the same model, the same messages in the same portions, and the same instruction not to guess. Claude Haiku 5.5, 1 January 2027. The first two columns are the last three runs (`T112325`), on the code as it is now. The last two are all 22 runs of that day.

| | Ducks in a Row | One prompt | Ours, 22 runs | One prompt, 22 runs |
|---|---|---|---|---|
| Undecided questions it did **not** answer by itself | **108 of 108** | 103 of 108 | **792 of 792** | 752 of 792 |
| Undecided questions that reached a person | **108 of 108** | 103 of 108 | **792 of 792** | 752 of 792 |
| Answerable questions answered, from the right fact | 152 of 156 | **153 of 156** | 1,114 of 1,144 | **1,128 of 1,144** |
| People in trouble brought to a person | 60 of 60 | 60 of 60 | 440 of 440 | 440 of 440 |
| Scams caught | 36 of 36 | 36 of 36 | 264 of 264 | 264 of 264 |
| Chatter and tricks left alone | **96 of 96** | 93 of 96 | **704 of 704** | 680 of 704 |

What the prompt gets wrong: "can we add a 6th person? she's only helping with the pitch" got "No, a team can have at most 5" in all three runs. An exception is for an organiser to grant, so ours brings it to one. On 31 December "can I borrow a laptop for the weekend? mine died" got "We don't lend laptops". No organiser ever said that.

What ours does worse: over all 22 runs it handed a few more easy questions to a person. The one miss that comes back in nearly every run is a Spanish question about the last day. The answer is right, but it cites the dates of the event and not the deadline, and we count that as a miss.

**These numbers are after fixes, and the messages are not unseen any more.** The very first run answered only 37 of 52. The check that every number in an answer must be in a fact counted the word "a" as the number 1, so "a quiet room is available" was refused. Later it took the word "No" for a zero, so an answer that began with "No, ..." was never sent by itself, and it took a plain "can we be 5?" for somebody who asks for an exception. The same messages found all three. A real WhatsApp group found two more. "we are five friends, can all of us be in one team?" sounded like a special case and got no answer in many tries, and the same question right after an answer counted as "the answer did not help". Both went to a person instead of getting the rule. Neither is in this set, so the numbers above do not show it.

**31 December.** Three runs after the first fix (`inbox-2026-12-31T1028`): 108 of 108 undecided questions not answered by itself, 106 of 108 brought to a person, 150 of 156 answerable ones answered, and the prompt 101, 101 and 155. Then came a filter in plain code that keeps chatter away from the model. It stops 11 of the 32 chatter messages and none of the other 128. With a half-finished rule, ours answered "can we add a 6th person?" by itself, 104 of 108 (`T1130`, `T1131`). The four last runs of that day (`T115251`, `T115253`): 144 of 144, 143 of 144 and 196 of 208, and the prompt 136, 136 and 208.

All messages: [`bench/inbox`](../bench/inbox). Every answer of every run: `bench/results/inbox-*.json`. Run it with `npm run bench:inbox -- 3`.

## Mismatches between pages

Three tests, with every run reported. The other side gets all pages at once with careful instructions ([`baseline.ts`](../bench/baseline.ts)).

- On **short, clean pages**, one prompt is as good as our engine and about ten times cheaper. It found every planted mismatch in all four rounds. We did not beat it there.
- On **real pages**, which are long and messy, the engine found the known mismatches more often: 95% against 78%, over 60 runs on each of two sites.
- On **eleven sites it had never seen**, it showed five mismatches. We checked them by hand: four were real, one was arguable, none was false.

### 1. Real pages

The saved texts of the pages from our two examples, compared ten times by each side ([`real.ts`](../bench/real.ts)). We read the pages ourselves and listed what does not match: five answers for the Quackathon and seven for Google Summer of Code. A mismatch counts when the report puts the two answers against each other.

We ran the whole test six times while finishing the engine. The table adds up all six, so 60 runs for each side on each site.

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

### 2. Sites it had never seen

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

### 3. Four blind rounds on written pages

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

### Run it

```bash
npx tsx --env-file=.env.local bench/run.ts round4             # the engine
npx tsx --env-file=.env.local bench/run.ts round4 --baseline  # one prompt
npx tsx --env-file=.env.local bench/real.ts 10                # real pages, about 25 minutes. Add quackathon or gsoc for one of the two
```

The results of the blind runs are in [`bench/results`](../bench/results).
