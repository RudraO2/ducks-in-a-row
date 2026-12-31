import {useState} from 'preact/hooks'
import type {ChannelKind,Guest,Lead} from '../../src/shared/room'
import {isOff,useRoom,nameOf} from './context'
import {CopyText,date,Form,Out,Roll,val} from './ui'
import {Icon,Sign} from './art'
import {path} from './room-api'
import {safeUrl} from './api'

function duration(minutes:number){
  let left=Math.abs(minutes)
  const parts:string[]=[]
  for(const [unit,size] of [['day',1440],['hour',60],['minute',1]] as const){
    const count=Math.floor(left/size)
    if(count)parts.push(count+' '+unit+(count===1?'':'s'))
    left%=size
  }
  return parts.join(' ')||'0 minutes'
}
export function Timeline(){
  const {r,run,busy,priorDue,go}=useRoom()
  const dates=r.facts.filter(f=>f.typed?.kind==='instant')
  const [reminder,choose]=useState(false),[anchor,bind]=useState(dates[0]?.id||'')
  const events=[...r.tasks,...r.reminders].sort((a,b)=>(a.due||'~').localeCompare(b.due||'~'))
  return <>
    <div class="between"><p class="hint">Everything hangs on a fact. Move the fact, and this moves with it. Times are for {r.zone.replace('_',' ')}.</p><button class="sub" disabled={busy('suggest-tasks')} onClick={()=>run({do:'suggest-tasks'})}>Suggest tasks</button></div>
    <div class="timeline">{events.map(t=>{
      const task='when' in t,when=task?t.when:t
      const f=r.facts.find(f=>f.id===when.factId)
      const offset=when.offset||0
      const previous=task?t.moved?.from:priorDue.get(t.id)
      return <article key={t.id} class="stack">
        <div class="between"><strong><Roll value={date(t.due,r.zone)}/></strong><small>{task?'Task':'Reminder · '+t.state}</small></div>
        {previous&&previous!==t.due&&<span class="warn">Moved from <del>{date(previous,r.zone)}</del></span>}
        {f&&<span>{offset?duration(offset)+(offset>0?' after ':' before '):'At '}{f.topic} · <Roll value={f.value}/></span>}
        {task?<label><input type="checkbox" checked={t.done} disabled={busy('task',t.id)} onChange={()=>run({do:'task',taskId:t.id,done:!t.done})}/>{t.title} {t.owner&&' · '+t.owner}</label>:
        <><p>{t.text.replaceAll('{topic}',f?.topic||'').replaceAll('{value}',f?.value||'').replaceAll('{left}',duration(offset))}</p><small>{t.channelIds.map(id=>nameOf(r,id)).join(', ')}</small></>}
        <details><summary>Options</summary><button class="warn" disabled={busy(task?'task':'remove-reminder',t.id)} onClick={()=>run(task?{do:'task',taskId:t.id,remove:true}:{do:'remove-reminder',reminderId:t.id})}>Remove {task?'task':'reminder'}</button></details>
      </article>
    })}</div>
    {!!r.plans.length&&<section class="stack"><h2>What changed</h2><div class="sheet flush">{r.plans.filter(p=>p.state!=='dropped').slice(0,10).map(p=><button class="line" key={p.id} onClick={()=>go('Change',p.id)}><b>{p.title}</b><span class={'chip '+({draft:'gold',running:'',done:'leaf',partly:'coral',dropped:''}[p.state])}>{{draft:'Draft',running:'On its way',done:'Done',partly:'Not finished',dropped:''}[p.state]}</span></button>)}</div></section>}
    <details class="panel"><summary>Add a task or a reminder</summary>
    <div class="tabs"><button aria-pressed={!reminder} onClick={()=>choose(false)}>Task</button>
    <button aria-pressed={reminder} onClick={()=>{choose(true);bind(anchor||dates[0]?.id||'')}}>Reminder</button></div>
    {reminder&&!dates.length?<p>Set a dated fact first to attach a reminder.</p>:<Form submit={async(d,form)=>{
      const offset=Number(val(d,'offset'))*Number(val(d,'unit'))*Number(val(d,'direction'))
      const channelIds=d.getAll('places').map(String)
      const result=await run(reminder?{do:'add-reminder',factId:anchor,offset,channelIds,text:val(d,'text')||undefined}:
        {do:'add-task',title:val(d,'title'),owner:val(d,'owner'),when:anchor?{factId:anchor,offset}:{at:new Date(val(d,'at')).toISOString()}})
      if(result){form.reset();bind(dates[0]?.id||'')}
    }}>
      {reminder?<><label>Post<textarea name="text" defaultValue="Only {left} left. {topic} {value}."/></label>
        <fieldset><legend>Places</legend>{r.channels.map(c=><label key={c.id}><input type="checkbox" name="places" value={c.id} defaultChecked={c.mode!=='hand'}/>{c.name}</label>)}</fieldset></>:
        <><label>Task<input name="title" required/></label><label>Owner<input name="owner"/></label></>}
      <label>When<select name="anchor" value={anchor} onChange={e=>bind(e.currentTarget.value)}>{dates.map(f=><option value={f.id} key={f.id}>{f.topic}</option>)}{!reminder&&<option value="">Fixed time</option>}</select></label>
      {anchor?<div class="offset">
        <label>Amount<input type="number" min="0" step="1" name="offset" defaultValue="1" required/></label>
        <label>Unit<select name="unit"><option value="60">Hours</option><option value="1">Minutes</option><option value="1440">Days</option></select></label>
        <label>Timing<select name="direction"><option value="-1">Before</option><option value="1">After</option></select></label>
      </div>:
        <label>Due in your local time<input type="datetime-local" name="at" required/></label>}
      <button class="cta" disabled={busy(reminder?'add-reminder':'add-task')}>Save {reminder?'reminder':'task'}</button>
    </Form>}</details>
  </>
}
function csv(guests:Guest[]){
  const cell=(v='')=>'"'+(/^[\s=+@-]/.test(v)?"'":'')+v.replaceAll('"','""')+'"'
  return 'data:text/csv;charset=utf-8,'+encodeURIComponent(['Name,Email,Team,State',...guests.map(g=>[g.name,g.email,g.team,g.state].map(cell).join(','))].join('\r\n'))
}
export function People(){
  const {r,run,busy}=useRoom()
  const [guests,show]=useState(false)
  return <>
    <div class="tabs"><button aria-pressed={!guests} onClick={()=>show(false)}>Sponsors and partners</button><button aria-pressed={guests} onClick={()=>show(true)}>Guests<small>{r.guests.length}</small></button></div>
    {guests?<><Form className="sheet stack" submit={d=>run({do:'settings',join:d.has('join'),seats:val(d,'seats')?Number(val(d,'seats')):null})}>
      <label class="switch"><input type="checkbox" name="join" defaultChecked={r.settings.join}/><span>People can sign up on the event page</span></label>
      <label>Seats before the waiting list<input type="number" name="seats" min="1" placeholder="No limit" defaultValue={r.settings.seats}/></label>
      <div class="actions"><button class="dark" disabled={busy('settings')}>Save</button><a class="sub" href={csv(r.guests)} download="guests.csv">Download CSV</a></div>
    </Form>
    {r.guests.map(g=><div class="sheet between" key={g.id}><div><b>{g.name}{g.team&&' · '+g.team}</b><p>{g.email}</p></div><label><span class="srOnly">Status of {g.name}</span><select value={g.state} disabled={busy('guest',g.id)} onChange={e=>run({do:'guest',guestId:g.id,state:e.currentTarget.value as Guest['state']})}><option value="in">In</option><option value="waiting">Waiting</option><option value="left">Left</option></select></label></div>)}</>:
    <><Form className="sheet stack" submit={d=>run({do:'find-leads',what:val(d,'what') as Lead['what'],brief:val(d,'brief')})}>
      <label>Find a<select name="what"><option value="sponsor">Sponsor</option><option value="partner">Partner</option></select></label>
      <label>Who could help?<input name="brief" placeholder="Local mapping communities" required/></label>
      <button class="cta" disabled={busy('find-leads')}>Find matches</button>
    </Form>
    {r.leads.map(l=><section key={l.id} class="sheet stack"><div class="between"><h3>{l.name}</h3><span class="chip">{l.what}</span></div>
      <p>{l.why}</p><blockquote>“{l.quote}” <Out url={l.url}>Source</Out></blockquote>
      {l.contact&&<p>{l.contact}</p>}
      {l.mail?<><b>{l.mail.subject}</b><p class="lines">{l.mail.text}</p>
        <div class="actions"><CopyText text={l.mail.subject+'\n\n'+l.mail.text}/><a class="sub" href={'mailto:'+encodeURIComponent(l.contact||'')+'?subject='+encodeURIComponent(l.mail.subject)+'&body='+encodeURIComponent(l.mail.text)}>Open mail draft</a></div></>:
        <button class="dark" disabled={busy('draft-mail',l.id)} onClick={()=>run({do:'draft-mail',leadId:l.id})}>Draft email</button>}
      <label>Status<select disabled={busy('lead',l.id)} value={l.state} onChange={e=>run({do:'lead',leadId:l.id,state:e.currentTarget.value as Lead['state']})}>{['new','drafted','contacted','yes','no'].map(s=><option key={s}>{s}</option>)}</select></label>
    </section>)}</>}
  </>
}
const GET_HELPER='git clone https://github.com/RudraO2/ducks-in-a-row && cd ducks-in-a-row/helper && npm install'
/** One link for the whole WhatsApp. Which groups count is decided by the switches in the window it opens. */
function WhatsApp(){
  const {run,busy,r}=useRoom()
  const [link,set]=useState('')
  if(r.practice)return <p>Practice events have made-up groups. Connect your WhatsApp from your own event.</p>
  return <div class="stack">
    <p>You scan one QR code. Then you see all your groups, each with its own switch. Everything starts off, and only the groups you turn on are read.</p>
    <ol class="pairingSteps">
      <li><strong>Get the program once</strong><p>It runs on your computer and keeps your login there. You need Node 22 or newer.</p><div class="actions"><code>{GET_HELPER}</code><CopyText text={GET_HELPER}/></div></li>
      <li><strong>Start it and leave it open</strong><div class="actions"><code>npm start</code><CopyText text="npm start"/></div></li>
      <li><strong>Choose your groups</strong><div class="actions"><button type="button" class="cta" disabled={busy('connect')} onClick={async()=>{
        const done=await run({do:'connect',kind:'whatsapp',live:true})
        if(!done?.link)return
        set(done.link);window.open(done.link,'_blank','noopener')
      }}>Open my WhatsApp groups <Icon name="external" size={18}/></button>{link&&<a href={link} target="_blank" rel="noopener noreferrer">Open it again</a>}</div></li>
    </ol>
    <small>It speaks with your own number. In each group you choose if proven answers go out by themselves, or if every answer waits for your yes.</small>
  </div>
}
const VIA={produck:'through Produck',direct:'direct',helper:'through your computer',practice:'practice'}
/** Every call, newest first, so that a person can see what happened when something went wrong. */
function CallLog(){
  const {r}=useRoom()
  const [only,show]=useState<'all'|'produck'|'trouble'>('all')
  const lines={all:r.log,produck:r.log.filter(l=>l.via==='produck'),trouble:r.log.filter(l=>l.outcome!=='ok')}
  return <details class="panel calls"><summary>Every call we made ({r.log.length})</summary>
    {r.log.length?<div class="tabs" role="group" aria-label="Which calls">{([['all','All'],['produck','Through Produck'],['trouble','Trouble']] as const).map(([id,name])=><button key={id} aria-pressed={only===id} onClick={()=>show(id)}>{name}<small>{lines[id].length}</small></button>)}</div>:<p>No calls yet.</p>}
    {!!r.log.length&&!lines[only].length&&<p>{only==='trouble'?'No trouble so far.':'None yet.'}</p>}
    {lines[only].toReversed().map(l=><div class="ruled" key={l.id}><div class="between"><strong>{l.service} · {l.what}</strong><b class={'result '+l.outcome}>{l.outcome==='ok'?'OK':l.outcome==='retried'?'Tried again':'Failed'} · {l.status||'no answer'}</b></div>
      <small>{date(l.at,r.zone)} · {VIA[l.via]} · {l.ms} ms</small>{l.note&&<p>{l.note}</p>}</div>)}</details>
}
export function Channels(){
  const {r,run,busy,go}=useRoom()
  const [place,choose]=useState<ChannelKind|'whatsapp-hand'>(r.practice?'page':'discord')
  const kind=place==='whatsapp-hand'?'whatsapp':place, helper=place==='whatsapp'
  const places=<><option value="discord">Discord</option><option value="telegram">Telegram</option><option value="slack">Slack</option><option value="whatsapp">WhatsApp</option><option value="whatsapp-hand">WhatsApp by hand</option><option value="page">Page by hand</option></>
  const [recent,set]=useState('')
  const channels=r.channels.slice().sort((a,b)=>Number(b.id===recent)-Number(a.id===recent)||Number(b.state==='pairing')-Number(a.state==='pairing'))
  return <>
    <details class="panel" open={!r.practice&&!r.channels.length}><summary>Connect a place</summary>
      {helper&&<label>Place<select value={place} onChange={e=>choose(e.currentTarget.value as typeof place)}>{places}</select></label>}
      {helper?<WhatsApp/>:<Form submit={async(d,form)=>{
        const done=await run({do:'connect',kind,name:val(d,'name')||undefined,address:val(d,'address')||undefined})
        const added=done?.room.channels.find(c=>c.kind===kind&&!r.channels.some(prev=>prev.id===c.id))
        if(!added)return
        if(done?.link&&safeUrl(done.link))sessionStorage.setItem('pair:'+r.id+':'+added.id,done.link)
        set(added.id)
        form.closest('details')!.open=false
      }}>
        <label>Place<select value={place} onChange={e=>choose(e.currentTarget.value as typeof place)}>{places}</select></label>
        <label>Name<input name="name" placeholder="Announcements"/></label>
        {kind!=='telegram'&&<label>{kind==='page'||kind==='whatsapp'?'Link':'Channel link or ID'}<input name="address" type={kind==='page'?'url':'text'} required={kind!=='whatsapp'}/></label>}
        <button class="cta" disabled={busy('connect')}>Connect</button>
        {r.practice&&<small>Practice events can add pages. Connect real chats from your own event.</small>}
      </Form>}
    </details>
    {channels.map(c=>{
      const link=sessionStorage.getItem('pair:'+r.id+':'+c.id)
      const check=c.mode==='live'&&c.kind!=='telegram'&&c.kind!=='whatsapp'
      const off=isOff(c)
      return <article key={c.id} class={'sheet stack channel '+c.state} id={'focus-'+c.id} tabIndex={-1}>
        <div class="between"><h3><Sign kind={c.kind} size={20}/><Out url={c.url}>{c.name}</Out></h3>
          <span role="status" class={'chip '+(c.state==='broken'?'coral':c.state==='pairing'?off?'':'gold':c.mode==='hand'?'':'leaf')}>{c.mode==='hand'?'By hand':c.state==='on'?'Connected':off?'Off':c.state==='pairing'?'Waiting for the code':'Lost contact'}</span>
        </div>
        {c.state==='pairing'&&!off?<ol class="pairingSteps">
          {link&&<li><div class="actions"><Out url={link}>Invite the bot</Out><CopyText text={link} label="Copy invite"/></div></li>}
          {c.code&&<li><strong>{c.kind==='telegram'?'If the bot is already there, post this code':'Post this code in '+c.name}</strong>
            <div class="actions"><code>{c.code}</code><CopyText text={c.code} label="Copy code"/></div></li>}
          {c.note&&<li>{c.note}</li>}
        </ol>:c.note&&<p>{c.note}</p>}
        {c.mode==='live'&&c.state!=='pairing'&&<label class="switch"><input type="checkbox" checked={!!c.ask} disabled={busy('channel',c.id)} onChange={()=>run({do:'channel',channelId:c.id,ask:!c.ask})}/><span>Ask me before each answer here</span></label>}
        <div class="actions">{check&&<button class="sub" disabled={busy('check-channel',c.id)} onClick={()=>run({do:'check-channel',channelId:c.id})}>Check connection</button>}
        <details class="quiet"><summary>Disconnect</summary><button class="warn" disabled={busy('remove-channel',c.id)} onClick={()=>run({do:'remove-channel',channelId:c.id})}>Yes, disconnect it</button></details></div>
      </article>
    })}
    <div class="actions"><button class="sub" disabled={busy('check-pages')} onClick={async()=>{if(await run({do:'check-pages'}))go('Inbox')}}>{busy('check-pages')?'Reading the pages…':'Check my public pages'}</button>
      {r.check&&<a href={path('r',r.check.id)}>{r.check.headline}</a>}</div>
    <CallLog/>
  </>
}
