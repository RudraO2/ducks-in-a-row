import {useState} from 'preact/hooks'
import type {Fact,Plan,Step} from '../../src/shared/room'
import {Icon} from './art'
import {useRoom,nameOf,outstanding} from './context'
import {CopyText,date,Form,Out,Roll,val} from './ui'
import {Water} from './water'

function FactEdit({f}:{f:Fact}){
  const {run,busy}=useRoom()
  const [value,set]=useState(f.value)
  return <Form submit={async d=>{
    const result=await run({do:'set-fact',factId:f.id,value:value.trim(),shown:d.has('shown')})
    if(result&&!result.planId)set(result.room.facts.find(x=>x.id===f.id)?.value||value)
  }}>
    {f.options?.map(o=><button key={o.from+o.value} type="button" class="sub" onClick={()=>set(o.value)}>{o.value} · {o.from}</button>)}
    <label>{f.topic}<input required value={value} onInput={e=>set(e.currentTarget.value)}/></label>
    <label><input type="checkbox" name="shown" defaultChecked={f.shown}/>Show on event page</label>
    <div class="actions"><button class="cta" disabled={busy||!value.trim()}>Review change <Icon name="arrow" size={18}/></button>
      <Out url={f.source.url}>{f.source.label}</Out></div>
    {!!f.history.length&&<details><summary>History</summary>{f.history.slice().reverse().map(h=><p key={h.at}><del>{h.from||'Open'}</del> → {h.to} · {h.by}, {date(h.at)}</p>)}</details>}
    <details><summary>Remove fact</summary><button type="button" class="warn" disabled={busy} onClick={()=>run({do:'remove-fact',factId:f.id})}>Remove {f.topic}</button></details>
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
export function Facts(){
  const {r,run,busy,focusId}=useRoom()
  return <>
    <details class="panel"><summary>Add a fact</summary>
      <Form submit={async(d,el)=>{if(await run({do:'set-fact',topic:val(d,'topic'),value:val(d,'value'),shown:true}))el.reset()}}>
        <label>Topic<input name="topic" required/></label><label>Answer<input name="value" required/></label>
        <button class="cta" disabled={busy}>Add fact</button>
      </Form>
    </details>
    <div>{r.facts.slice().sort((a,b)=>a.state.localeCompare(b.state)).map(f=><FactRow f={f} key={f.id} first={focusId===f.id||(!focusId&&f.state==='open')}/>)}</div>
    <h2>Notes for common questions</h2>
    {r.notes.map(n=><details class="ruled" key={n.id}><summary>{n.title}</summary><p>{n.text}</p><button class="warn" disabled={busy} onClick={()=>run({do:'remove-note',noteId:n.id})}>Remove note</button></details>)}
    <Form submit={async(d,el)=>{if(await run({do:'add-note',title:val(d,'title'),text:val(d,'text')}))el.reset()}}>
      <label>Question<input required name="title"/></label><label>Answer<textarea name="text" required/></label><button class="sub" disabled={busy}>Save note</button>
    </Form>
  </>
}
export function Pond(){
  const {r,go}=useRoom()
  const open=r.cards.filter(c=>c.state==='open')
  const away=outstanding(r)
  const plans=r.plans.filter(p=>p.state!=='dropped')
  const pending=plans.filter(p=>p.state!=='done')
  const dateFact=r.facts.find(f=>/submit|deadline|end/i.test(f.topic))||r.facts.find(f=>f.typed?.kind==='instant')
  const different=(name:string)=>r.facts.find(f=>f.state==='open'&&f.options?.some(o=>o.from.toLowerCase()===name.toLowerCase()))
  const birds=r.channels.map(c=>{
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
    <section><div class="between"><h2>Needs you</h2><button onClick={()=>go('Inbox')}>Inbox ({open.length}) <Icon name="arrow" size={17}/></button></div>
      {pending.map(p=><button key={p.id} class="jump" onClick={()=>go('Change',p.id)}><b>{p.title}</b><span>{p.state==='draft'?'Review':'Finish change'}</span></button>)}
      {r.facts.filter(f=>f.state==='open').map(f=><button class="jump" key={f.id} onClick={()=>go('Facts',f.id)}><b>{f.topic}</b><span>{f.options?.length?f.options.length+' answers':'Open fact'}</span></button>)}
      {open.map(c=><button class="jump" key={c.id} onClick={()=>go('Inbox',c.id)}><b>{c.title}</b><span>{c.kind==='question'?c.messages.length+' asked':c.kind}</span></button>)}
      {!open.length&&!pending.length&&!r.facts.some(f=>f.state==='open')&&<p>No open cards or changes.</p>}
    </section>
    <section><div class="between"><h2>Facts</h2><button onClick={()=>go('Facts')}>All facts <Icon name="arrow" size={17}/></button></div>
    {r.facts.filter(f=>f.state==='set').map(f=><FactRow f={f} key={f.id}/>)}</section>
    {!!plans.length&&<section><h2>Recent changes</h2>{plans.slice(0,6).map(p=><button class="jump" key={p.id} onClick={()=>go('Change',p.id)}>{p.title}<span>{p.state}</span></button>)}</section>}
    <p>{r.counts.answered} answers sent · {r.counts.corrected} posts corrected · {r.counts.stopped} stopped</p>
  </>
}
export function Announce(){
  const {r,busy,run,go}=useRoom()
  return <>
    <Form submit={d=>run({do:'announce',brief:val(d,'brief')})}>
      <label>What should people know?<textarea name="brief" required placeholder="Demo room opens at six. Bring your laptop."/></label>
      <button class="cta" disabled={busy}>Draft a post <Icon name="arrow"/></button>
    </Form>
    {r.plans.filter(p=>p.state==='draft').map(p=><button class="jump" key={p.id} onClick={()=>go('Change',p.id)}>{p.title} <span>Review draft</span></button>)}
  </>
}
function StepLine({s,p,text}:{s:Step;p:Plan;text:string}){
  const {r,busy,run}=useRoom()
  const c=r.channels.find(c=>c.id===s.channelId)
  const hand=s.kind==='hand'&&s.state==='ready'&&p.state!=='draft'&&p.state!=='running'
  const url=r.posts.find(post=>post.id===s.postId)?.url||c?.url
  return <div class={'step '+s.state}>
    <div class="between"><strong>{{edit:'Correct old post',post:'New post',hand:'Paste by hand'}[s.kind]}</strong>
      {p.state!=='draft'&&<b>{{ready:hand?'Needs you':'Waiting',running:'Sending…',skipped:'Skipped',done:'Confirmed',failed:'Failed'}[s.state]}</b>}</div>
    {s.before&&<del>{s.before}</del>}
    <p>{p.state==='draft'&&(s.kind==='post'||!s.before)?text:s.after}</p>
    {s.note&&<p class="warn">{s.note}</p>}
    {hand&&<div class="actions"><CopyText text={s.after}/>{url&&<Out url={url}>Open</Out>}<button class="cta" disabled={busy} onClick={()=>run({do:'step-done',planId:p.id,stepId:s.id})}>I pasted it</button></div>}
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
  return <>
    <h2>{p.title}</h2>
    {p.changes.map(c=><div class="delta" key={c.factId}><del>{c.from||'Open'}</del> <Icon name="arrow"/> <strong><Roll value={c.to}/></strong></div>)}
    {draft&&p.notes.map(n=><p key={n}>{n}</p>)}
    {draft?<label>New post<textarea value={text} onInput={e=>set(e.currentTarget.value)}/></label>:<>
      <Water birds={groups.filter(g=>g.label!=='Skipped')}/>
      <div aria-live="polite" class="between"><h3><Roll value={groups.filter(g=>!g.away).length}/> of {groups.filter(g=>g.label!=='Skipped').length} places confirmed</h3>
      {groups.some(g=>g.label==='By hand')&&p.state!=='running'&&<button class="sub" onClick={()=>document.querySelector<HTMLButtonElement>('.step.ready .cta')?.focus()}>Go to hand step</button>}
      {retry&&<button class="cta" disabled={busy} onClick={()=>run({do:'retry-plan',planId:p.id})}><Icon name="retry"/>Retry failed</button>}</div>
      {p.changes.length>0&&<button class="back" onClick={()=>go('Plan')}>See tasks and reminders <Icon name="arrow" size={16}/></button>}
    </>}
    {groups.sort((a,b)=>draft?0:Number(b.away)-Number(a.away)).map(g=>{
      const included=g.steps.some(s=>!skip.includes(s.id))
      return <section key={g.id} class="place"><div class="between"><h3>{g.name}</h3>
        {draft&&<label><input type="checkbox" checked={included} onChange={()=>omit(included?[...new Set([...skip,...g.steps.map(s=>s.id)])]:skip.filter(id=>!g.steps.some(s=>s.id===id)))}/>{included?'Include':'Skipped'}</label>}</div>
        {(!draft||included)&&g.steps.map(s=><StepLine key={s.id} s={s} text={text} p={p}/>)}
      </section>
    })}
    {draft?<div class="approve actions">{notice&&<p role="alert" class="warn">{notice}</p>}<button class="cta" disabled={busy||!!notice||(!text.trim()&&p.steps.some(s=>s.kind==='post'&&!skip.includes(s.id)))||!!places.length&&skip.length===p.steps.length} onClick={approve}>Approve change <Icon name="check"/></button>
      <button disabled={busy} onClick={async()=>{if(await run({do:'drop-plan',planId:p.id}))go('Pond')}}>Discard</button></div>:
      <button class="dark" onClick={()=>go('Pond')}>Back to pond</button>}
  </>
}
export function Change(){
  const {r,focusId}=useRoom()
  const p=r.plans.find(p=>p.id===focusId)
  return p?<Review p={p}/>:<p>This change is no longer available. Open the pond to see recent changes.</p>
}
