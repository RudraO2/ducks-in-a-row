import {useState} from 'preact/hooks'
import type {ChannelKind,Guest,Lead} from '../../src/shared/room'
import {useRoom,nameOf} from './context'
import {CopyText,date,Form,Out,Roll,val} from './ui'
import {path} from './room-api'
import {safeUrl} from './api'

export function Timeline(){
  const {r,run,busy,priorDue}=useRoom()
  const dates=r.facts.filter(f=>f.typed?.kind==='instant')
  const [reminder,choose]=useState(false),[anchor,bind]=useState(dates[0]?.id||'')
  const events=[...r.tasks,...r.reminders].sort((a,b)=>(a.due||'~').localeCompare(b.due||'~'))
  return <>
    <div class="between"><strong>Timeline · {r.zone}</strong><button class="sub" disabled={busy} onClick={()=>run({do:'suggest-tasks'})}>Suggest tasks</button></div>
    <div class="timeline">{events.map(t=>{
      const task='when' in t,when=task?t.when:t
      const f=r.facts.find(f=>f.id===when.factId)
      const offset=when.offset||0
      const previous=task?t.moved?.from:priorDue.get(t.id)
      return <article key={t.id} class="stack">
        <div class="between"><strong><Roll value={date(t.due,r.zone)}/></strong><small>{task?'Task':'Reminder · '+t.state}</small></div>
        {previous&&previous!==t.due&&<span class="warn">Moved from <del>{date(previous,r.zone)}</del></span>}
        {f&&<span>{Math.abs(offset)} min {offset>0?'after':'before'} {f.topic} · <Roll value={f.value}/></span>}
        {task?<label><input type="checkbox" checked={t.done} disabled={busy} onChange={()=>run({do:'task',taskId:t.id,done:!t.done})}/>{t.title} {t.owner&&' · '+t.owner}</label>:
        <><p>{t.text.replaceAll('{topic}',f?.topic||'').replaceAll('{value}',f?.value||'').replaceAll('{left}',Math.abs(offset)+' min')}</p><small>{t.channelIds.map(id=>nameOf(r,id)).join(', ')}</small></>}
        <details><summary>Options</summary><button class="warn" disabled={busy} onClick={()=>run(task?{do:'task',taskId:t.id,remove:true}:{do:'remove-reminder',reminderId:t.id})}>Remove {task?'task':'reminder'}</button></details>
      </article>
    })}</div>
    <div class="switches"><button aria-pressed={!reminder} onClick={()=>choose(false)}>Add task</button>
    <button aria-pressed={reminder} onClick={()=>{choose(true);bind(anchor||dates[0]?.id||'')}}>Add reminder</button></div>
    {reminder&&!dates.length?<p>Set a dated fact first to attach a reminder.</p>:<Form submit={async(d,form)=>{
      const offset=Number(val(d,'offset'))
      const channelIds=d.getAll('places').map(String)
      const result=await run(reminder?{do:'add-reminder',factId:anchor,offset,channelIds,text:val(d,'text')||undefined}:
        {do:'add-task',title:val(d,'title'),owner:val(d,'owner'),when:anchor?{factId:anchor,offset}:{at:new Date(val(d,'at')).toISOString()}})
      if(result){form.reset();bind(dates[0]?.id||'')}
    }}>
      {reminder?<><label>Post<textarea name="text" defaultValue="Only {left} left. {topic} {value}."/></label>
        <fieldset><legend>Places</legend>{r.channels.map(c=><label key={c.id}><input type="checkbox" name="places" value={c.id} defaultChecked={c.mode!=='hand'}/>{c.name}</label>)}</fieldset></>:
        <><label>Task<input name="title" required/></label><label>Owner<input name="owner"/></label></>}
      <label>When<select name="anchor" value={anchor} onChange={e=>bind(e.currentTarget.value)}>{dates.map(f=><option value={f.id} key={f.id}>{f.topic}</option>)}{!reminder&&<option value="">Fixed time</option>}</select></label>
      {anchor?<label>Minutes from the fact (negative means before)<input type="number" name="offset" defaultValue="-60" required/></label>:
        <label>Due in your local time<input type="datetime-local" name="at" required/></label>}
      <button class="cta" disabled={busy}>Save {reminder?'reminder':'task'}</button>
    </Form>}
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
    <div class="switches"><button aria-pressed={!guests} onClick={()=>show(false)}>Sponsors and partners</button><button aria-pressed={guests} onClick={()=>show(true)}>Guests ({r.guests.length})</button></div>
    {guests?<><Form submit={d=>run({do:'settings',join:d.has('join'),seats:val(d,'seats')?Number(val(d,'seats')):null})}>
      <label><input type="checkbox" name="join" defaultChecked={r.settings.join}/>Accept sign-ups</label>
      <label>Seats before the waiting list<input type="number" name="seats" min="1" placeholder="No limit" defaultValue={r.settings.seats}/></label>
      <div class="actions"><button class="dark" disabled={busy}>Save</button><a class="sub" href={csv(r.guests)} download="guests.csv">Download CSV</a></div>
    </Form>
    {r.guests.map(g=><div class="ruled between" key={g.id}><div><b>{g.name} · {g.team}</b><p>{g.email}</p></div><label>Guest status<select value={g.state} disabled={busy} onChange={e=>run({do:'guest',guestId:g.id,state:e.currentTarget.value as Guest['state']})}><option value="in">In</option><option value="waiting">Waiting</option><option value="left">Left</option></select></label></div>)}</>:
    <><Form submit={d=>run({do:'find-leads',what:val(d,'what') as Lead['what'],brief:val(d,'brief')})}>
      <label>Find a<select name="what"><option value="sponsor">Sponsor</option><option value="partner">Partner</option></select></label>
      <label>Who could help?<input name="brief" placeholder="Local mapping communities" required/></label>
      <button class="cta" disabled={busy}>Find matches</button>
    </Form>
    {r.leads.map(l=><section key={l.id} class="stack ruled"><div class="between"><h2>{l.name}</h2><strong>{l.what}</strong></div>
      <p>{l.why}</p><blockquote>“{l.quote}” <Out url={l.url}>Source</Out></blockquote>
      {l.contact&&<p>{l.contact}</p>}
      {l.mail?<><b>{l.mail.subject}</b><p class="lines">{l.mail.text}</p>
        <div class="actions"><CopyText text={l.mail.subject+'\n\n'+l.mail.text}/><a class="sub" href={'mailto:'+encodeURIComponent(l.contact||'')+'?subject='+encodeURIComponent(l.mail.subject)+'&body='+encodeURIComponent(l.mail.text)}>Open mail draft</a></div></>:
        <button class="dark" disabled={busy} onClick={()=>run({do:'draft-mail',leadId:l.id})}>Draft email</button>}
      <label>Status<select disabled={busy} value={l.state} onChange={e=>run({do:'lead',leadId:l.id,state:e.currentTarget.value as Lead['state']})}>{['new','drafted','contacted','yes','no'].map(s=><option key={s}>{s}</option>)}</select></label>
    </section>)}</>}
  </>
}
export function Channels(){
  const {r,run,busy,go}=useRoom()
  const [link,set]=useState(''),[kind,choose]=useState<ChannelKind>('discord')
  return <>
    <details class="panel"><summary>Connect a place</summary>
      <Form submit={async d=>{
        const done=await run({do:'connect',kind,name:val(d,'name')||undefined,address:val(d,'address')||undefined})
        set(done?.link||'')
      }}>
        <label>Place<select value={kind} onChange={e=>choose(e.currentTarget.value as ChannelKind)}>
          <option value="discord">Discord</option><option value="telegram">Telegram</option><option value="slack">Slack</option><option value="whatsapp">WhatsApp by hand</option><option value="page">Page by hand</option>
        </select></label>
        <label>Name<input name="name" placeholder="Announcements"/></label>
        <label>{kind==='page'||kind==='whatsapp'?'Link':'Channel address or ID'}<input name="address" type={kind==='page'?'url':'text'} required={kind==='page'}/></label>
        <button class="cta" disabled={busy}>Connect</button>
        {link&&safeUrl(link)&&<Out url={link}>Open invite</Out>}
      </Form>
    </details>
    {r.channels.map(c=><article key={c.id} class="ruled stack">
      <div class="between"><h3><Out url={c.url}>{c.name}</Out></h3><b class={c.state==='broken'?'warn':''}>{c.mode==='hand'?'By hand':c.state==='on'?'Connected':c.state==='pairing'?'Pairing':'Needs attention'}</b></div>
      {c.note&&<p>{c.note}</p>}
      {c.code&&c.state==='pairing'&&<div class="actions">Post this code in {c.name} <code>{c.code}</code><CopyText text={c.code}/></div>}
      <div class="between"><button class="sub" disabled={busy} onClick={()=>run({do:'check-channel',channelId:c.id})}>Check connection</button>
      <details><summary>Disconnect</summary><button class="warn" disabled={busy} onClick={()=>run({do:'remove-channel',channelId:c.id})}>Remove place</button></details></div>
    </article>)}
    <div class="actions"><button class="dark" disabled={busy} onClick={async()=>{if(await run({do:'check-pages'}))go('Inbox')}}>Check pages</button>
      {r.check&&<a href={path('r',r.check.id)}>{r.check.headline}</a>}</div>
    <h2>Call log</h2>{!r.log.length&&<p>No calls yet.</p>}
    {r.log.map(l=><div class="ruled" key={l.id}><div class="between"><strong>{l.service} · {l.what}</strong><b class={l.outcome==='failed'?'warn':''}>{l.status} · {l.outcome}</b></div>
      <small>{date(l.at,r.zone)} · {l.via} · {l.ms} ms</small>{l.note&&<p>{l.note}</p>}</div>)}
  </>
}
