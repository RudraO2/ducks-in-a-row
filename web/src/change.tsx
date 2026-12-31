import {useState} from 'preact/hooks'
import type {Card,Fact,Plan,Step} from '../../src/shared/room'
import {Icon} from './art'
import {useRoom,nameOf,outstanding,cardOrder,deadline,teamQuestion} from './context'
import {CopyText,date,Diff,Form,Out,Roll,val} from './ui'
import {Water} from './water'

function FactEdit({f}:{f:Fact}){
  const {run,busy,focusId,r}=useRoom()
  const moving=focusId===f.id&&deadline(r)?.id===f.id
  const [value,set]=useState(f.value)
  return <Form submit={async d=>{
    const result=await run({do:'set-fact',factId:f.id,value:value.trim(),shown:d.has('shown')})
    if(result&&!result.planId)set(result.room.facts.find(x=>x.id===f.id)?.value||value)
  }}>
    {f.options?.map(o=><button key={o.from+o.value} type="button" class="sub" onClick={()=>set(o.value)}>{o.value} · {o.from}</button>)}
    <label>{f.topic}<input id={'focus-'+f.id} placeholder={moving?'9 pm':undefined} onFocus={e=>{if(moving)e.currentTarget.select()}} required value={value} onInput={e=>set(e.currentTarget.value)}/></label>
    <label><input type="checkbox" name="shown" defaultChecked={f.shown}/>Show on event page</label>
    <div class="actions"><button class="cta" disabled={busy('set-fact',f.id)||!value.trim()}>Review change <Icon name="arrow" size={18}/></button>
      <Out url={f.source.url}>{f.source.label}</Out></div>
    {!!f.history.length&&<details><summary>History</summary>{f.history.slice().reverse().map(h=><p key={h.at}><del>{h.from||'Open'}</del> → {h.to} · {h.by}, {date(h.at)}</p>)}</details>}
    <details class="quiet"><summary>Remove fact</summary><button type="button" class="warn" disabled={busy('remove-fact',f.id)} onClick={()=>run({do:'remove-fact',factId:f.id})}>Remove {f.topic}</button></details>
  </Form>
}
function FactRow({f,first=false}:{f:Fact;first?:boolean}){
  const [edit,toggle]=useState(first)
  const {r}=useRoom()
  const mismatch=r.cards.find(c=>c.state==='open'&&c.fix?.factId===f.id)?.fix
  return <div class="ruled">
    <button class="factRow" aria-expanded={edit} onClick={()=>toggle(!edit)}>
      <strong>{f.topic}</strong><span class={f.state==='open'?'warn':''}><Roll value={f.state==='open'?'Choose an answer':f.value}/></span>
      <Icon name={edit?'close':'down'} size={18}/>
    </button>
    {mismatch&&<p class="warn">{mismatch.page} still says {mismatch.from}</p>}
    {edit&&<FactEdit key={f.updatedAt} f={f}/>}
  </div>
}
/** The crew keeps writing where it already writes. */
function Docs(){
  const {r,run,busy}=useRoom()
  const docs=r.docs||[]
  return <section class="stack">
    <div class="between"><h2>Living documents</h2>{!!docs.length&&<button class="sub" disabled={busy('read-docs')} onClick={()=>run({do:'read-docs'})}><Icon name="retry" size={17}/>Read again</button>}</div>
    {!docs.length&&<p>Keep your FAQ in Google Docs, Notion or any public page. We answer from it with a link. When a date in it changes, the corrections for every channel wait here for your yes.</p>}
    {docs.map(d=><div class="ruled stack" key={d.id}>
      <div class="between"><strong><Out url={d.url}>{d.title}</Out></strong><b role="status" class={d.state==='broken'?'warn':''}>{d.state==='broken'?'Needs attention':'Following'}</b></div>
      {d.note&&<p class={d.state==='broken'?'warn':''}>{d.note}</p>}
      <div class="between"><small>Last change {date(d.changedAt,r.zone)}</small>
        <details class="quiet"><summary>Stop following</summary><button class="warn" disabled={busy('remove-doc',d.id)} onClick={()=>run({do:'remove-doc',docId:d.id})}>Remove document</button></details></div>
    </div>)}
    <Form submit={async(d,el)=>{if(await run({do:'add-doc',url:val(d,'url')}))el.reset()}}>
      <label>Link of a document<input name="url" required inputMode="url" placeholder="https://docs.google.com/document/…"/></label>
      <small>Share it with “anyone with the link” first.</small>
      <button class="sub" disabled={busy('add-doc')}>Follow it</button>
    </Form>
  </section>
}
export function Facts(){
  const {r,run,busy,focusId}=useRoom()
  return <>
    <details class="panel"><summary>Add a fact</summary>
      <Form submit={async(d,el)=>{if(await run({do:'set-fact',topic:val(d,'topic'),value:val(d,'value'),shown:true}))el.reset()}}>
        <label>Topic<input name="topic" required/></label><label>Answer<input name="value" required/></label>
        <button class="cta" disabled={busy('set-fact')}>Add fact</button>
      </Form>
    </details>
    <div>{r.facts.slice().sort((a,b)=>a.state.localeCompare(b.state)).map(f=><FactRow f={f} key={f.id} first={focusId===f.id||(!focusId&&f.state==='open')}/>)}</div>
    <Docs/>
    <h2>Notes for common questions</h2>
    {r.notes.filter(n=>!n.docId).map(n=><details class="ruled" key={n.id}><summary>{n.title}</summary><p>{n.text}</p><button class="warn" disabled={busy('remove-note',n.id)} onClick={()=>run({do:'remove-note',noteId:n.id})}>Remove note</button></details>)}
    <Form submit={async(d,el)=>{if(await run({do:'add-note',title:val(d,'title'),text:val(d,'text')}))el.reset()}}>
      <label>Question<input required name="title"/></label><label>Answer<textarea name="text" required/></label><button class="sub" disabled={busy('add-note')}>Save note</button>
    </Form>
  </>
}
function FirstRun(){
  const {r,go,busy}=useRoom()
  const storageKey='tour-dismissed:'+r.id
  const [hidden,dismiss]=useState(localStorage.getItem(storageKey)==='yes')
  const end=deadline(r),team=r.facts.find(f=>/team size/i.test(f.topic))
  const question=r.cards.find(c=>c.state==='open'&&teamQuestion(c))
  const steps=[
    {title:'Move the deadline',done:!!end?.history.some(h=>h.from!==h.to),open:()=>go('Facts',end?.id)},
    {title:'Answer the team size question',done:r.cards.some(c=>teamQuestion(c)&&c.state==='done'&&c.answer)||team?.state==='set'&&!!team.history.length,
      open:()=>question?go('Inbox',question.id):busy('sync')?go('Inbox','team-pending'):go('Facts',team?.id)},
    {title:'Ask something as a participant',done:r.chat?.some(m=>m.who==='You'),open:()=>go('Chat')}
  ]
  const n=steps.filter(s=>s.done).length
  if(hidden||n===3)return null
  return <section class="tour">
    <div class="between"><strong>Try three things · <Roll value={n}/> of 3</strong>
      <button aria-label="Dismiss practice checklist" onClick={()=>{dismiss(true);localStorage.setItem(storageKey,'yes')}}><Icon name="close" size={17}/></button>
    </div>
    <div class="missions">{steps.map((s,i)=><button key={s.title} class={s.done?'achieved':''} onClick={s.open}>
      <span>{s.done?<Icon name="check" size={17}/>:i+1}</span>{s.done&&<span class="srOnly">Done</span>}{s.title}</button>)}</div>
  </section>
}
export function Pond(){
  const {r,go}=useRoom()
  const open=r.cards.filter(c=>c.state==='open').sort(cardOrder)
  const urgent=open.filter(c=>['care','shield','broken'].includes(c.kind))
  const line=(c:Card)=><button class={'jump arrival '+c.kind} key={c.id} onClick={()=>go('Inbox',c.id)}><b>{c.title}</b><span>{{question:c.messages.length+' asked',care:'Needs a person',shield:c.danger==='key'?'Leaked key':'Scam',broken:'Connection',page:'Wrong page'}[c.kind]}</span></button>
  const away=outstanding(r)
  const plans=r.plans.filter(p=>p.state!=='dropped')
  const pending=plans.filter(p=>p.state!=='done')
  const dateFact=deadline(r)
  const different=(name:string)=>r.facts.find(f=>f.state==='open'&&f.options?.some(o=>o.from.toLowerCase()===name.toLowerCase()))
  // A WhatsApp group that was switched off is not one of the places any more.
  const birds=r.channels.filter(c=>!(c.kind==='whatsapp'&&c.mode==='live'&&c.state==='pairing')).map(c=>{
    const diff=different(c.name),failed=c.state==='broken'
    return {...c,failed,away:away.has(c.id)||!!diff,label:failed?'Check connection':c.state==='pairing'?'Pairing':away.has(c.id)?'Needs a hand':diff?diff.topic:'In row'}
  })
  const out=birds.filter(b=>b.away).length
  return <>
    {birds.length?<div class="pondBlock"><Water birds={birds}/>
      <div class="between"><strong><Roll value={birds.length-out}/> of {birds.length} places in row</strong><button onClick={()=>go('Channels')}>Channels <Icon name="arrow" size={17}/></button></div>
    </div>:<button class="sub" onClick={()=>go('Channels')}>Connect a place</button>}
    {dateFact&&<div class="highlight between"><div><small>{dateFact.topic}</small><h3><Roll value={dateFact.value||'To be confirmed'}/></h3></div>
      <button class="cta" onClick={()=>go('Facts',dateFact.id)}>Change date <Icon name="arrow" size={18}/></button></div>}
    {r.practice&&<FirstRun/>}
    <section><div class="between"><h2>Needs you</h2><button onClick={()=>go('Inbox')}>Inbox ({open.length}) <Icon name="arrow" size={17}/></button></div>
      {pending.map(p=><button key={p.id} class="jump" onClick={()=>go('Change',p.id)}><b>{p.title}</b><span>{p.state==='draft'?'Review':'Finish change'}</span></button>)}
      {urgent.map(line)}
      {r.facts.filter(f=>f.state==='open').map(f=><button class="jump" key={f.id} onClick={()=>go('Facts',f.id)}><b>{f.topic}</b><span>{f.options?.length?f.options.length===1?'1 answer':f.options.length+' answers':'Open fact'}</span></button>)}
      {open.filter(c=>!urgent.includes(c)).map(line)}
      {!open.length&&!pending.length&&!r.facts.some(f=>f.state==='open')&&<p>No open cards or changes.</p>}
    </section>
    <section><div class="between"><h2>Facts</h2><button onClick={()=>go('Facts')}>All facts <Icon name="arrow" size={17}/></button></div>
    {r.facts.filter(f=>f.state==='set').map(f=><FactRow f={f} key={f.id}/>)}</section>
    {!!plans.length&&<section><h2>Recent changes</h2>{plans.slice(0,6).map(p=><button class="jump" key={p.id} onClick={()=>go('Change',p.id)}>{p.title}<span>{p.state}</span></button>)}</section>}
    <p>{r.counts.answered} answers sent · {r.counts.corrected} posts corrected · {r.counts.stopped} stopped{!!r.counts.quiet&&<> · {r.counts.quiet} chatty messages skipped without AI</>}</p>
  </>
}
export function Announce(){
  const {r,busy,run,go}=useRoom()
  return <>
    <Form submit={d=>run({do:'announce',brief:val(d,'brief')})}>
      <label>What should people know?<textarea name="brief" required placeholder="Demo room opens at six. Bring your laptop."/></label>
      <button class="cta" disabled={busy('announce')}>Draft a post <Icon name="arrow"/></button>
    </Form>
    {r.plans.filter(p=>p.state==='draft').map(p=><button class="jump" key={p.id} onClick={()=>go('Change',p.id)}>{p.title} <span>Review draft</span></button>)}
  </>
}
function StepLine({s,p,text}:{s:Step;p:Plan;text:string}){
  const {r,busy,run}=useRoom()
  const c=r.channels.find(c=>c.id===s.channelId)
  const hand=s.kind==='hand'&&s.state==='ready'&&p.state!=='draft'&&p.state!=='running'
  const fact=r.facts.find(f=>f.id===s.factId)
  const url=r.posts.find(post=>post.id===s.postId)?.url||c?.url||(c?.kind==='whatsapp'?'https://wa.me/?text='+encodeURIComponent(s.after):undefined)
  return <div class={'step '+s.state}>
    <div class="between"><strong>{{edit:'Correct old post',post:'New post',hand:fact?.topic||'Paste by hand'}[s.kind]}</strong>
      {p.state!=='draft'&&<b>{{ready:hand?'Needs you':'Waiting',running:'Sending…',skipped:'Skipped',done:'Confirmed',failed:'Failed'}[s.state]}</b>}</div>
    {s.before?<Diff from={s.before} to={s.after}/>:<p>{p.state==='draft'&&s.kind==='post'?text:s.after}</p>}
    {s.note&&<p class="warn">{s.note}</p>}
    {hand&&<div class="actions"><CopyText text={s.after}/>{url&&<Out url={url}>{c?.kind==='whatsapp'?'Open WhatsApp':'Open'}</Out>}<button class="cta" disabled={busy('step-done',s.id)} onClick={()=>run({do:'step-done',planId:p.id,stepId:s.id})}>I pasted it</button></div>}
  </div>
}
function Review({p}:{p:Plan}){
  const {r,busy,run,go}=useRoom()
  const [text,set]=useState(p.text),[skip,omit]=useState(p.steps.filter(s=>s.state==='skipped').map(s=>s.id))
  const [notice,warn]=useState('')
  const draft=p.state==='draft'
  const places=[...new Set(p.steps.map(s=>s.channelId))]
  const groups=places.map(id=>{
    const steps=p.steps.filter(s=>s.channelId===id)
    const included=steps.filter(s=>s.state!=='skipped')
    const failed=included.some(s=>s.state==='failed'),done=included.length>0&&included.every(s=>s.state==='done')
    const hand=included.some(s=>s.kind==='hand'&&s.state==='ready')
    const label=failed?'Failed':done?'Confirmed':!included.length?'Skipped':hand?'By hand':included.some(s=>s.state==='running')?'Sending':'Waiting'
    return {id,steps,name:nameOf(r,id),kind:r.channels.find(c=>c.id===id)?.kind||'page' as const,failed,away:!done,label}
  })
  // The news stands once at the top of a draft. Repeating it for each place would hide the corrections.
  const news=(s:Step)=>!s.before&&!s.factId&&(s.kind==='post'||s.after===p.text)
  const readers=groups.filter(g=>g.steps.some(news))
  const only=groups.filter(g=>g.steps.every(news))
  const toggle=(steps:Step[],on:boolean)=>omit(on?skip.filter(id=>!steps.some(s=>s.id===id)):[...new Set([...skip,...steps.map(s=>s.id)])])
  async function approve(){
    if(text!==p.text||skip.length||p.steps.some(s=>s.state==='skipped')){
      const result=await run({do:'edit-plan',planId:p.id,text,skip})
      if(!result)return
      const updated=result.room.plans.find(next=>next.id===p.id)
      if(!updated||updated.state!=='draft'||updated.steps.some(s=>skip.includes(s.id)!==(s.state==='skipped'))){
        warn('The places changed. Reopen this draft from the pond and check them before approving.')
        return
      }
    }
    window.scrollTo(0,0)
    await run({do:'approve-plan',planId:p.id})
  }
  const retry=groups.some(g=>g.failed)
  const jobs=!draft&&p.state!=='running'?groups.filter(g=>g.steps.some(s=>s.kind==='hand'&&s.state==='ready')):[]
  const rest=groups.filter(g=>!jobs.includes(g))
  const [checked,report]=useState('')
  async function checkPages(){
    const done=await run({do:'check-pages'})
    if(done){
      const plan=done.room.plans.find(plan=>plan.id===p.id)
      const remaining=plan?.steps.filter(s=>s.kind==='hand'&&s.state==='ready'&&r.channels.find(c=>c.id===s.channelId)?.kind==='page')||[]
      report(remaining.length?'Pages checked. Still waiting on '+new Set(remaining.map(s=>s.channelId)).size+' of them.':'Pages checked. No page edits left on this change.')
    }
  }
  return <>
    <h2>{p.title}</h2>
    {p.changes.map(c=><div class="delta" key={c.factId}><del>{c.from||'Open'}</del> <Icon name="arrow"/> <strong><Roll value={c.to}/></strong></div>)}
    {draft&&p.notes.map(n=><p key={n}>{n}</p>)}
    {draft?!!readers.length&&<section class="news stack"><label>The news<textarea value={text} onInput={e=>set(e.currentTarget.value)}/></label>
      <fieldset class="readers"><legend>Goes to</legend>{readers.map(g=>{const mine=g.steps.filter(news),on=mine.some(s=>!skip.includes(s.id))
        return <label key={g.id}><input type="checkbox" checked={on} onChange={()=>toggle(mine,!on)}/>{g.name}{mine.some(s=>s.kind==='hand')&&<small>you paste it</small>}</label>})}</fieldset>
    </section>:<>
      <Water birds={groups.filter(g=>g.label!=='Skipped')}/>
      <div aria-live="polite" class="between"><h3><Roll value={groups.filter(g=>!g.away).length}/> of {groups.filter(g=>g.label!=='Skipped').length} places confirmed</h3>

      {retry&&<button class="cta" disabled={busy('retry-plan',p.id)} onClick={()=>run({do:'retry-plan',planId:p.id})}><Icon name="retry"/>Retry failed</button>}</div>
      {!!jobs.length&&<section class="handJobs stack">
        <div class="between"><h2>Your turn, {jobs.length} {jobs.length===1?'place':'places'}</h2>
          {jobs.some(g=>g.kind==='page')&&<button class="sub" disabled={busy('check-pages')} onClick={checkPages}>{busy('check-pages')?'Checking pages…':'Check the pages for me'}</button>}</div>
        {jobs.map(g=><section class="place" key={g.id}><h3>{g.name}</h3>
          {g.steps.map(s=><StepLine key={s.id} s={s} text={text} p={p}/>)}</section>)}
      </section>}
      {checked&&<p role="status">{checked}</p>}
      {p.changes.length>0&&<button class="back" onClick={()=>go('Plan')}>See tasks and reminders <Icon name="arrow" size={16}/></button>}
    </>}
    {draft&&groups.length>only.length&&<h2 class="correct">Old words it will correct</h2>}
    {rest.filter(g=>!draft||!only.includes(g)).sort((a,b)=>draft?0:Number(b.away)-Number(a.away)).map(g=>{
      const mine=draft?g.steps.filter(s=>!news(s)):g.steps
      const included=mine.some(s=>!skip.includes(s.id))
      return <section key={g.id} class="place"><div class="between"><h3>{g.name}</h3>
        {draft&&<label><input type="checkbox" checked={included} onChange={()=>toggle(mine,!included)}/>{included?'Correct it':'Leave it'}</label>}</div>
        {(!draft||included)&&g.steps.filter(s=>!draft||!news(s)).map(s=><StepLine key={s.id} s={s} text={text} p={p}/>)}
      </section>
    })}
    {draft?<div class="approve actions">{notice&&<p role="alert" class="warn">{notice}</p>}<button class="cta" disabled={busy('approve-plan',p.id)||!!notice||(!text.trim()&&p.steps.some(s=>s.kind==='post'&&!skip.includes(s.id)))||!!places.length&&skip.length===p.steps.length} onClick={approve}>Approve change <Icon name="check"/></button>
      <button disabled={busy('drop-plan',p.id)} onClick={async()=>{if(await run({do:'drop-plan',planId:p.id}))go('Pond')}}>Discard</button></div>:
      <button class="dark" onClick={()=>go('Pond')}>Back to pond</button>}
  </>
}
export function Change(){
  const {r,focusId}=useRoom()
  const p=r.plans.find(p=>p.id===focusId)
  return p?<Review p={p}/>:<p>This change is no longer available. Open the pond to see recent changes.</p>
}
