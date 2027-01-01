import { store } from './store.js';

/**
 * A made-up event with three public pages that anyone may change, so that a visitor can
 * see the whole loop on live pages: check, fix, check again. Only preset values can be
 * chosen. Nobody can publish their own words here.
 */
export const PAGES = ['event', 'listing', 'slides'] as const;
type PageName = (typeof PAGES)[number];

const FIELDS = {
  closes: ['{sunday}, 6:00 pm IST', '{sunday}, 9:00 pm IST'],
  team: ['1 to 4 people', '1 to 5 people'],
  fee: ['Free', '₹200 per team'],
} as const;
type Field = keyof typeof FIELDS;
type State = Record<PageName, Record<Field, number>>;

const START: State = {
  event: { closes: 0, team: 0, fee: 0 },
  listing: { closes: 1, team: 0, fee: 0 },
  slides: { closes: 0, team: 0, fee: 0 },
};

/** A practice room picks its own weekend, and may add the value that its organiser chose. */
export interface Setup {
  /** The Sunday of the event. */
  sunday: string;
  truth?: Partial<Record<Field, string>>;
}
const setupKey = (id: string): string => `practice/${id}/setup.json`;
export const setUp = (id: string, setup: Setup): Promise<boolean> => store.write(setupKey(id), setup);
export const setupOf = async (id: string): Promise<Setup> => (await store.read<Setup>(setupKey(id))) ?? { sunday: '2027-03-14' };

const dayOf = (sunday: string, add: number, weekday = true): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...(weekday && { weekday: 'long' }), day: 'numeric', month: 'long', year: 'numeric' }).format(Date.parse(`${sunday}T00:00:00Z`) + add * 864e5).replace(',', '');

/** What each field can say today. */
export function choices(setup: Setup): Record<Field, string[]> {
  return Object.fromEntries(
    (Object.keys(FIELDS) as Field[]).map((f) => {
      const own = setup.truth?.[f];
      const all = FIELDS[f].map((v) => v.replace('{sunday}', dayOf(setup.sunday, 0)));
      return [f, own && !all.includes(own) ? [...all, own] : all];
    }),
  ) as Record<Field, string[]>;
}

export const isPond = (id: string): boolean => /^[\w-]{6,20}$/.test(id);

export async function load(id: string): Promise<State> {
  const state = structuredClone(START);
  // Every choice is a file of its own, so that two people changing two things do not undo each other.
  await Promise.all(
    PAGES.flatMap((page) =>
      (Object.keys(FIELDS) as Field[]).map(async (field) => {
        const value = await store.read<number>(`practice/${id}/${page}-${field}.json`);
        if (value !== undefined) state[page][field] = value;
      }),
    ),
  );
  return state;
}

export async function change(id: string, page: string, field: string, value: number): Promise<boolean> {
  if (!isPond(id) || !(PAGES as readonly string[]).includes(page) || !Object.hasOwn(FIELDS, field)) return false;
  if (!Number.isInteger(value) || !(value in choices(await setupOf(id))[field as Field])) return false;
  await store.write(`practice/${id}/${page}-${field}.json`, value);
  return true;
}

const TITLES: Record<PageName, string> = {
  event: 'Paper Boat Weekend',
  listing: 'Paper Boat Weekend on Campus Board',
  slides: 'Paper Boat Weekend, opening slides',
};

export async function render(id: string, page: PageName): Promise<string> {
  const [state, setup] = await Promise.all([load(id), setupOf(id)]);
  const now = state[page];
  const fields = choices(setup);
  const v = (f: Field): string => fields[f][now[f]] ?? fields[f][0]!;
  const [starts, results] = [`${dayOf(setup.sunday, -1)}, 10:00 am IST`, dayOf(setup.sunday, 2, false)];
  const year = setup.sunday.slice(0, 4);
  const link = (p: PageName, words: string): string => `<a href="/practice/${id}/${p}">${words}</a>`;
  const bodies: Record<PageName, string> = {
    event: `<h1>Paper Boat Weekend ${year}</h1>
<p>Two days to design a boat that crosses the college pond. Run by the Paper Boat Club, Lakeside College.</p>
<h2>Dates</h2><p>Starts ${starts}. Entries close ${v('closes')}. Results on ${results}.</p>
<h2>Taking part</h2><p>Teams of ${v('team')}. Entry fee: ${v('fee')}. Boats must be made of paper and tape only.</p>
<p>${link('listing', 'Our listing on Campus Board')} · ${link('slides', 'Opening slides')}</p>`,
    listing: `<h1>Paper Boat Weekend ${year}</h1><p>Posted by the organiser, Paper Boat Club.</p>
<ul><li>Start: ${starts}</li><li>Entries close: ${v('closes')}</li><li>Team size: ${v('team')}</li><li>Entry fee: ${v('fee')}</li><li>Results: ${results}</li></ul>
<p>Official page: ${link('event', 'Paper Boat Weekend')}</p>`,
    slides: `<h1>Paper Boat Weekend ${year}, opening slides</h1>
<section><h2>Welcome aboard</h2><p>Paper Boat Club, Lakeside College.</p></section>
<section><h2>Rules in one minute</h2><p>Team up: ${v('team')}. Paper and tape only. Entry fee: ${v('fee')}.</p></section>
<section><h2>Clock</h2><p>We start ${starts}. Entries close ${v('closes')}. Results on ${results}.</p></section>
<p>${link('event', 'Event page')}</p>`,
  };
  // The choices appear after a click, so a reader of the page never takes them for facts.
  const controls = JSON.stringify({ id, page, now, fields }).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${TITLES[page]}</title>
<style>body{font:18px/1.6 system-ui,sans-serif;max-width:42rem;margin:0 auto;padding:2rem 1.25rem 12rem;color:#123;background:${page === 'event' ? '#fff' : page === 'listing' ? '#f3f8f4' : '#eef4fb'}}h1{line-height:1.15}aside{font-size:15px;background:#fff1b8;border-radius:10px;padding:.5rem 1rem}a{color:#0b5a8a}section{border:2px solid #cfdeea;border-radius:10px;padding:1rem 1.5rem;margin:1rem 0;background:#fff}#edit{position:fixed;inset:auto 0 0;background:#123a55;color:#fff;padding:1rem 1.25rem;display:flex;gap:.75rem 1.5rem;flex-wrap:wrap;align-items:end}#edit label{display:grid;font-size:.95rem}#edit select{font:inherit;padding:.4rem;border-radius:6px;border:0}#edit p{margin:0;flex-basis:100%}#edit button{font:inherit;font-weight:600;padding:.6rem 1.2rem;border:0;border-radius:999px;background:#ffd23f;color:#123a55;cursor:pointer}</style></head>
<body><aside>A made-up event with three pages, so that you can try Ducks in a Row.</aside>${bodies[page]}<script>
const c=${controls};const bar=document.createElement('div');bar.id='edit';const go=document.createElement('button');go.textContent='Change this page';
const open=()=>{go.remove();sessionStorage.setItem('edit','1');const t=document.createElement('p');t.textContent='You run this page. Choose what it says, then go back to Ducks in a Row and check again.';bar.append(t);
const names={closes:'Entries close',team:'Team size',fee:'Entry fee'};
for(const f in c.fields){const l=document.createElement('label');l.textContent=names[f];const s=document.createElement('select');c.fields[f].forEach((x,i)=>{const o=new Option(x,i);o.selected=c.now[f]===i;s.add(o)});
s.onchange=async()=>{
  const selects=bar.querySelectorAll('select');
  selects.forEach(x=>x.disabled=true);
  t.setAttribute('role','status');
  t.textContent='Saving…';
  try {
    const reply=await fetch('/api/practice',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:c.id,page:c.page,field:f,value:Number(s.value)})});
    if(!reply.ok || (await reply.json()).ok!==true)throw new Error();
    location.reload();
  } catch {
    s.value=String(c.now[f]);
    selects.forEach(x=>x.disabled=false);
    t.textContent='Could not save that change. Please try again.';
  }
};l.append(s);bar.append(l)}
};go.onclick=open;bar.append(go);document.body.append(bar);if(sessionStorage.getItem('edit')||self!==top)open();</script></body></html>`;
}
