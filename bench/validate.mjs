import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const kinds = ['site','listing','slides','docs','repo','video','social','pdf','pasted','other'];
const owners = ['organiser','third-party','unknown'];
const groups = ['contradiction', 'trap', 'correction'];
const ids = new Set();
let errors = 0, sources = 0, planted = 0, guards = 0, min = Infinity, max = 0;
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function strings(obj, keys) {
  for (const key of keys) check(typeof obj?.[key] === 'string' && obj[key].trim(), 'Missing or empty ' + key);
}
function list(a, name, low = 0, high = Infinity) {
  check(Array.isArray(a) && a.length >= low && a.length <= high, 'Invalid list or count for ' + name);
  return a;
}
function unique(a, what) {
  check(new Set(a).size === a.length, 'Duplicate ' + what);
}
function problem(where, e) {
  console.error(where + ' — ' + e.message);
  errors++;
}
async function validate(dir, id, round2) {
  const c = JSON.parse(await readFile(join(dir, 'case.json'), 'utf8'));
  strings(c, ['id','subject','group']);
  check(!ids.has(c.id), 'Duplicate case id ' + c.id);
  check(c.id === id && /^\d\d-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id), 'Expected matching nn-slug id and folder');
  ids.add(id);
  check(groups.includes(c.group), 'Unknown group');
  const files = new Map();
  let hasLongPage = false;
  for (const s of list(c.sources, 'sources', 2, 5)) {
    strings(s, ['file','label','kind','owner','url']);
    check(/^[\w.-]+\.md$/.test(s.file) && !files.has(s.file), 'Bad or duplicate filename ' + s.file);
    check(kinds.includes(s.kind) && owners.includes(s.owner), 'Bad source kind or owner');
    const url = new URL(s.url);
    check(url.protocol === 'https:' && url.hostname.endsWith('.example') && !url.username && !url.password, 'Invalid URL ' + s.url);
    const body = await readFile(join(dir, s.file), 'utf8');
    const n = body.split(/\s+/u).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
    check(n >= 250 && n <= (round2 ? 4000 : 900), s.file + ' contains ' + n + ' words');
    if (n >= 1800) hasLongPage = true;
    for (const [link] of body.matchAll(/https?:\/\/[^\s)>\]]+/gi))
      check(new URL(link).hostname.endsWith('.example'), 'Non-example link in ' + s.file);
    files.set(s.file, body);
    min = Math.min(min,n);
    max = Math.max(max,n);
    sources++;
  }
  unique(c.sources.map(s => s.url), 'URL');
  unique(c.sources.map(s => s.label), 'label');
  for (const file of await readdir(dir))
    check(file === 'case.json' || files.has(file), 'Unlisted file ' + file);
  function anchor(file, text) {
    check(files.get(file)?.includes(text), 'Missing exact anchor in ' + file + ' — ' + text);
  }
  const trap = c.group === 'trap';
  const positives = list(c.expect?.disagree, 'disagree', trap ? 0 : 1, trap ? 0 : 4);
  const negatives = list(c.expect?.mustNotDisagree, 'mustNotDisagree', trap ? 1 : 0);
  unique([...positives,...negatives].map(q => q.question), 'expected question');
  for (const q of positives) {
    strings(q, ['question']);
    const answers = list(q.answers, 'answers', 2);
    unique(answers.map(a => a.value), 'answer value');
    for (const a of answers) {
      strings(a, ['value', 'anchor']);
      unique(list(a.sources, 'answer sources', 1), 'answer source');
      for (const file of a.sources) anchor(file, a.anchor);
    }
    check(new Set(answers.flatMap(a => a.sources)).size >= 2, 'Expected multiple sources');
    check(q.pick === null || answers.some(a => a.value === q.pick), 'Invalid pick');
    if (c.group === 'correction') {
      const pick = answers.find(a => a.value === q.pick);
      check(pick && c.sources.some(s => s.owner === 'organiser' && pick.sources.includes(s.file)), 'Missing official pick');
    }
  }
  for (const q of negatives) {
    strings(q, ['question','why']);
    const pairs = list(q.anchors, 'guard anchors', 2);
    unique(pairs.map(a => JSON.stringify([a.source,a.text])), 'guard anchor');
    for (const a of pairs) {
      strings(a, ['source','text']);
      anchor(a.source,a.text);
    }
  }
  planted += positives.length;
  guards += negatives.length;
  return { group: c.group, hasLongPage };
}

for (const [split, target] of [['cases-dev',[4,4,2]], ['cases-test',[8,8,4]], ['cases-round2',[8,6,6]], ['cases-round3',[8,6,6]], ['cases-round4',[8,6,6]]]) {
  const dir = join(root, split);
  const counts = [0,0,0];
  const round2 = split === 'cases-round2' || split === 'cases-round3' || split === 'cases-round4';
  let longCases = 0;
  try {
    for (const id of await readdir(dir)) {
      try {
        const { group, hasLongPage } = await validate(join(dir,id), id, round2);
        if (hasLongPage) longCases++;
        counts[groups.indexOf(group)]++;
      } catch (e) { problem(split + '/' + id,e); }
    }
    console.log(split + ' — ' + groups.map((g,i) => counts[i] + ' ' + g).join(', '));
    check(counts.every((n,i) => n === target[i]), 'Expected counts ' + target.join('/'));
    if (round2) check(longCases >= 8, 'Expected at least 8 cases with a page of 1800 words or more, found ' + longCases);
  } catch (e) { problem(split,e); }
}
if (errors) {
  console.error(errors + ' validation error(s)');
  process.exitCode = 1;
} else {
  console.log(ids.size + ' cases, ' + sources + ' sources (' + min + '–' + max + ' words), ' +
    planted + ' planted disagreements, ' + guards + ' negative checks. All anchors verified.');
}
