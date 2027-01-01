import {AskAll,VoteCard} from './vote'
import {useState} from 'preact/hooks'
import type {Fact,Plan,Step} from '../../src/shared/room'
import {Icon,Keeper,Sign} from './art'
import {useRoom,nameOf,deadline} from './context'
import {CopyText,date,Diff,Form,Grow,Out,Roll,val} from './ui'
import {Row} from './water'

function FactEdit({f}:{f:Fact}){
  const {run,busy,focusId,r}=useRoom()
  const moving=focusId===f.id&&deadline(r)?.id===f.id
  const [value,set]=useState(f.value)
  return <Form submit={async d=>{
    const result=await run({do:'set-fact',factId:f.id,value:value.trim(),shown:d.has('shown')})
    if(result&&!result.planId)set(result.room.facts.find(x=>x.id===f.id)?.value||value)
  }}>
    {!!f.options?.length&&<div class="chips">{f.options.map(o=><button key={o.from+o.value} type="button" class="pick" aria-pressed={value===o.value} onClick={()=>set(o.value)}><b>{o.value}</b><small>{o.from}</small></button>)}</div>}
    <label>New answer<input aria-label={f.topic} id={'focus-'+f.id} placeholder={moving?'9 pm':undefined} onFocus={e=>{if(moving)e.currentTarget.select()}} required value={value} onInput={e=>set(e.currentTarget.value)}/></label>
    <label class="switch"><input type="checkbox" name="shown" defaultChecked={f.shown}/><span>Show it on the event page</span></label>
    <div class="actions"><button class="cta" disabled={busy('set-fact',f.id)||!value.trim()}>Show me what changes<Icon name="arrow" size={18}/></button>
      <Out url={f.source.url}>{f.source.label}</Out></div>
    {!!f.history.length&&<details><summary>History</summary>{f.history.slice().reverse().map(h=><p key={h.at}><del>{h.from||'Open'}</del> → {h.to} · {h.by}, {date(h.at)}</p>)}</details>}
    <details class="quiet"><summary>Remove fact</summary><button type="button" class="warn" disabled={busy('remove-fact',f.id)} onClick={()=>run({do:'remove-fact',factId:f.id})}>Remove {f.topic}</button></details>
  </Form>
}
function FactRow({f,first=false}:{f:Fact;first?:boolean}){
  const [edit,toggle]=useState(first)
  const {r}=useRoom()
  const mismatch=r.cards.find(c=>c.state==='open'&&c.fix?.factId===f.id)?.fix
  return <div class={'fact'+(edit?' open':'')}>
    <button class="factRow" aria-expanded={edit} onClick={()=>toggle(!edit)}>
      <strong>{f.topic}</strong><span class={f.state==='open'?'warn':''}><Roll value={f.state==='open'?f.options?.length?'Pages disagree':'Not decided':f.value}/></span>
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
    <div class="between"><h2>Documents we follow</h2>{!!docs.length&&<button class="sub" disabled={busy('read-docs')} onClick={()=>run({do:'read-docs'})}><Icon name="retry" size={17}/>Read again</button>}</div>
    {!docs.length&&<p>Keep your FAQ in Google Docs, Notion or any public page. We answer from it with a link. When a date in it changes, the corrections for every channel wait here for your yes.</p>}
    {docs.map(d=><div class="sheet stack" key={d.id}>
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
    <p class="hint">Answers come only from here. Change one, and every place that said it gets corrected.</p>
    <div class="sheet flush">{r.facts.slice().sort((a,b)=>a.state.localeCompare(b.state)).map(f=><FactRow f={f} key={f.id} first={focusId===f.id||(!focusId&&f.state==='open'&&!!f.options?.length)}/>)}</div>
    <details class="panel"><summary>Add a fact</summary>
      <Form submit={async(d,el)=>{if(await run({do:'set-fact',topic:val(d,'topic'),value:val(d,'value'),shown:true}))el.reset()}}>
        <label>Topic<input name="topic" required/></label><label>Answer<input name="value" required/></label>
        <button class="cta" disabled={busy('set-fact')}>Add fact</button>
      </Form>
    </details>
    <Docs/>
    <section class="stack"><h2>Answers given once</h2><p class="hint">You or the crew wrote these. The next person who asks gets them at once.</p>
    <div class="sheet flush">{r.notes.filter(n=>!n.docId).map(n=><details class="fact" key={n.id}><summary class="factRow"><strong>{n.title}</strong><span>{n.used?'Helped '+n.used+(n.used===1?' person':' people'):''}</span></summary><p>{n.text}</p><button class="warn" disabled={busy('remove-note',n.id)} onClick={()=>run({do:'remove-note',noteId:n.id})}>Remove</button></details>)}</div>
    <details class="panel"><summary>Write one yourself</summary><Form submit={async(d,el)=>{if(await run({do:'add-note',title:val(d,'title'),text:val(d,'text')}))el.reset()}}>
      <label>Question<input required name="title"/></label><label>Answer<textarea name="text" required/></label><button class="sub" disabled={busy('add-note')}>Save</button>
    </Form></details></section>
  </>
}
export function Announce(){
  const {r,busy,run,go,focusId}=useRoom()
  const [kind,choose]=useState<'say'|'ask'|'sum'>(focusId==='ask'?'ask':'say')
  const past=(r.votes||[]).filter(v=>v.picked!==undefined).reverse()
  return <>
    <div class="tabs" role="group" aria-label="What to send">{([['say','Tell'],['ask','Ask for a vote'],['sum','Sum up today']] as const).map(([id,name])=><button key={id} aria-pressed={kind===id} onClick={()=>choose(id)}>{name}</button>)}</div>
    {kind==='ask'?<AskAll/>:kind==='sum'?<section class="sheet stack"><p>One short message for people who missed the chat: what changed today, what others asked, and what comes next. It uses only your facts and the answers that were given.</p>
      <button class="cta" disabled={busy('recap')} onClick={()=>run({do:'recap'})}>{busy('recap')?'Writing…':'Draft it'}<Icon name="arrow"/></button></section>:<>
    <p class="hint">A few words are enough. You see the finished post before anybody else does.</p>
    <Form className="sheet stack" submit={d=>run({do:'announce',brief:val(d,'brief')})}>
      <label>What should people know?<textarea name="brief" required placeholder="Demo room opens at six. Bring your laptop."/></label>
      <button class="cta" disabled={busy('announce')}>Draft a post <Icon name="arrow"/></button>
    </Form></>}
    {r.plans.filter(p=>p.state==='draft').map(p=><button class="line" key={p.id} onClick={()=>go('Change',p.id)}><b>{p.title}</b><span class="chip gold">Draft</span></button>)}
    {kind==='ask'&&!!past.length&&<section class="stack"><h2>Earlier votes</h2>{past.map(v=><VoteCard v={v} key={v.id}/>)}</section>}
  </>
}
/** Something new to read, and not an old text that gets corrected. */
export const isNews=(s:Step,p:Plan)=>!s.before&&!s.factId&&!s.replyTo&&(s.kind==='post'||s.after===p.text)
type Choice={p:Plan;skip:string[];set:(skip:string[])=>void}
/** A draft step with a note can not be done, such as a correction that WhatsApp does not allow any more. It stays off. */
const flip=(skip:string[],steps:Step[],on:boolean)=>on?skip.filter(id=>!steps.some(s=>s.id===id&&!s.note)):[...new Set([...skip,...steps.map(s=>s.id)])]
const byPlace=(steps:Step[])=>[...new Set(steps.map(s=>s.channelId))].map(id=>({id,steps:steps.filter(s=>s.channelId===id)}))
export function Readers({p,skip,set}:Choice){
  const {r}=useRoom()
  const places=byPlace(p.steps.filter(s=>isNews(s,p)))
  if(!places.length)return null
  return <div class="chips" role="group" aria-label="Goes to">{places.map(({id,steps})=>{
    const on=steps.some(s=>!skip.includes(s.id)),c=r.channels.find(c=>c.id===id)
    return <button type="button" class="pick" key={id} aria-pressed={on} onClick={()=>set(flip(skip,steps,!on))}><Sign kind={c?.kind||'page'} size={16}/>{nameOf(r,id)}{steps.some(s=>s.kind==='hand')&&<small>you paste it</small>}</button>
  })}</div>
}
export function Corrections({p,skip,set,open=false}:Choice&{open?:boolean}){
  const {r}=useRoom()
  const old=p.steps.filter(s=>!isNews(s,p)),places=byPlace(old)
  if(!old.length)return null
  const on=old.filter(s=>!skip.includes(s.id)),n=on.filter(s=>!s.replyTo).length,told=[...new Set(on.flatMap(s=>s.replyTo?[s.who||'Somebody']:[]))]
  const replies=old.filter(s=>s.replyTo),whom=[...new Set(replies.map(s=>s.who||'Somebody'))],names=(list:string[])=>list.length>3?list.length+' people':list.join(' and ')
  return <details class="old" open={open}><summary>{n} old {n===1?'text gets':'texts get'} corrected in {places.filter(g=>g.steps.some(s=>!skip.includes(s.id)&&!s.replyTo)).length} {places.length===1?'place':'places'}{!!told.length&&<>. {names(told)} {told.length===1?'hears':'hear'} that the answer changed</>}</summary>
    {!!replies.length&&<label class="switch"><input type="checkbox" checked={!!told.length} onChange={()=>set(flip(skip,replies,!told.length))}/><span>Tell {names(whom)}, under {whom.length===1?'the question':'their questions'}</span></label>}
    {places.map(({id,steps})=>{
      const on=steps.some(s=>!skip.includes(s.id)),c=r.channels.find(c=>c.id===id)
      return <section class="place" key={id}><label class="switch"><input type="checkbox" checked={on} onChange={()=>set(flip(skip,steps,!on))}/><span><Sign kind={c?.kind||'page'} size={16}/> {nameOf(r,id)}{steps.some(s=>s.kind==='hand')&&<small>Only you can edit it. You get the words to paste</small>}</span></label>
        {on&&steps.filter(s=>!skip.includes(s.id)).map(s=><div class="step" key={s.id}>{s.replyTo&&<small>Reply to {s.who}</small>}{s.before?<Diff from={s.before} to={s.after}/>:<p>{s.after}</p>}</div>)}</section>
    })}
  </details>
}
function places(p:Plan,r:ReturnType<typeof useRoom>['r']){
  return byPlace(p.steps.filter(s=>s.state!=='skipped')).map(({id,steps})=>{
    const failed=steps.some(s=>s.state==='failed'),done=steps.every(s=>s.state==='done')
    const hand=steps.some(s=>s.kind==='hand'&&s.state==='ready')
    return {id,steps,name:nameOf(r,id),kind:r.channels.find(c=>c.id===id)?.kind||'page' as const,failed,away:!done,hand,
      label:failed?'Did not arrive':done?'Done':steps.some(s=>s.state==='running')?'On its way':hand?'Your turn':'Next'}
  })
}
/** What has arrived, what failed, and what only a person can paste. */
export function Progress({p}:{p:Plan}){
  const {r,busy,run}=useRoom()
  const [checked,report]=useState('')
  const groups=places(p,r)
  const jobs=p.state==='running'?[]:groups.filter(g=>g.hand)
  const failed=groups.filter(g=>g.failed)
  const loose=groups.filter(g=>g.steps.some(s=>/not pinned/.test(s.note||'')))
  async function checkPages(){
    const done=await run({do:'check-pages'})
    const left=done?.room.plans.find(x=>x.id===p.id)?.steps.filter(s=>s.kind==='hand'&&s.state==='ready'&&r.channels.find(c=>c.id===s.channelId)?.kind==='page')
    if(left)report(left.length?new Set(left.map(s=>s.channelId)).size+' still to do. The pages still show the old words.':'All pages are right.')
  }
  return <div class="stack">
    <Row boats={groups}/>
    <div class="between" aria-live="polite"><b><Roll value={groups.filter(g=>!g.away).length}/> of {groups.length} places done</b>
      {!!failed.length&&<button class="cta" disabled={busy('retry-plan',p.id)} onClick={()=>run({do:'retry-plan',planId:p.id})}><Icon name="retry" size={18}/>Try {failed.length===1?failed[0]!.name:failed.length+' places'} again</button>}</div>
    {failed.map(g=><p class="warn" key={g.id}>{g.name}: {g.steps.find(s=>s.state==='failed')?.note||'It did not arrive'}</p>)}
    {!!loose.length&&<p class="hint">Sent, but not pinned in {loose.map(g=>g.name).join(', ')}. {loose.some(g=>g.kind==='telegram')&&'In Telegram, make the bot an admin who may pin. '}{loose.some(g=>g.kind==='discord')&&'In Discord, give its role the right to pin. '}The next one is pinned then.</p>}
    {!!jobs.length&&<section class="yours stack"><div class="between"><h3>Your turn in {jobs.length} {jobs.length===1?'place':'places'}</h3>
      {jobs.some(g=>g.kind==='page')&&<button class="sub" disabled={busy('check-pages')} onClick={checkPages}>{busy('check-pages')?'Looking…':'I did it, check the pages'}</button>}</div>
      {checked&&<p role="status">{checked}</p>}
      {jobs.map(g=><section class="place" key={g.id}><strong><Sign kind={g.kind} size={16}/> {g.name}</strong>{g.steps.map(s=><StepLine key={s.id} s={s} p={p}/>)}</section>)}
    </section>}
  </div>
}
function StepLine({s,p}:{s:Step;p:Plan}){
  const {r,busy,run}=useRoom()
  const c=r.channels.find(c=>c.id===s.channelId)
  const hand=s.kind==='hand'&&s.state==='ready'&&p.state!=='running'
  const url=r.posts.find(post=>post.id===s.postId)?.url||c?.url||(c?.kind==='whatsapp'?'https://wa.me/?text='+encodeURIComponent(s.after):undefined)
  return <div class={'step '+s.state}>
    {s.replyTo&&<small>Reply to {s.who}</small>}{s.before?<Diff from={s.before} to={s.after}/>:<p>{s.after}</p>}
    {s.note&&<p class="warn">{s.note}</p>}
    {hand&&<div class="actions"><CopyText text={s.after}/>{url&&<Out url={url}>{c?.kind==='whatsapp'?'Open WhatsApp':'Open it'}</Out>}<button class="dark" disabled={busy('step-done',s.id)} onClick={()=>run({do:'step-done',planId:p.id,stepId:s.id})}>I pasted it</button></div>}
  </div>
}
function Review({p}:{p:Plan}){
  const {r,busy,run,go}=useRoom()
  const [text,set]=useState(p.text),[skip,omit]=useState(p.steps.filter(s=>s.state==='skipped').map(s=>s.id))
  const [notice,warn]=useState('')
  const draft=p.state==='draft'
  const news=p.steps.filter(s=>isNews(s,p)),told=news.some(s=>!skip.includes(s.id))
  async function approve(){
    if(text!==p.text||skip.length||p.steps.some(s=>s.state==='skipped')){
      const result=await run({do:'edit-plan',planId:p.id,...(p.rev&&{rev:p.rev}),text,skip})
      if(!result)return
      const updated=result.room.plans.find(next=>next.id===p.id)
      if(!updated||updated.state!=='draft'||updated.steps.some(s=>skip.includes(s.id)!==(s.state==='skipped')))
        return warn('The places changed while you were looking. Open this draft again from Home and check it once more.')
    }
    window.scrollTo(0,0)
    await run({do:'approve-plan',planId:p.id,...(p.rev&&{rev:p.rev})})
  }
  return <>
    {!p.changes.length&&<h2>{p.title}</h2>}
    {p.changes.map(c=><div class="delta" key={c.factId}><small>{c.topic}</small><del>{c.from||'Open'}</del><Icon name="arrow" size={18}/><strong><Roll value={c.to}/></strong></div>)}
    {draft?<>
      {!!news.length&&<section class="sheet stack">{told?<Grow label="The message" value={text} set={set}/>:<p>Nobody gets a new message. Only the old texts are corrected.</p>}
        <Readers p={p} skip={skip} set={omit}/>
        {news.some(s=>s.kind==='post')&&<label class="switch"><input type="checkbox" checked={!!p.pin} disabled={busy('edit-plan',p.id)} onChange={()=>run({do:'edit-plan',planId:p.id,pin:!p.pin})}/><span>Pin it where we are allowed to</span></label>}</section>}
      <Corrections p={p} skip={skip} set={omit} open/>
      {p.notes.map(n=><p class="hint" key={n}>{n}</p>)}
      <div class="approve actions">{notice&&<p role="alert" class="warn">{notice}</p>}<button class="cta" disabled={busy('approve-plan',p.id)||busy('edit-plan',p.id)||!!notice||(!text.trim()&&told)||!!p.steps.length&&skip.length===p.steps.length} onClick={approve}><Icon name="check" size={19}/>Do it</button>
        <button disabled={busy('drop-plan',p.id)} onClick={async()=>{if(await run({do:'drop-plan',planId:p.id}))go('Home')}}>Not now</button></div>
    </>:<>
      <section class="sheet"><Progress p={p}/></section>
      {p.state==='done'&&<div class="calm"><Keeper pose="party" size={150}/><p><b>Every place says the same.</b><br/>{p.changes.length?'Tasks and reminders moved with it.':'Everybody has your message.'}</p></div>}
      <details class="old"><summary>What was sent</summary>{places(p,r).map(g=><section class="place" key={g.id}><strong><Sign kind={g.kind} size={16}/> {g.name}</strong>{g.steps.filter(s=>!(s.kind==='hand'&&s.state==='ready')).map(s=><StepLine key={s.id} s={s} p={p}/>)}</section>)}</details>
      <div class="actions"><button class="dark" onClick={()=>go('Home')}>Back home</button>{p.changes.length>0&&<button onClick={()=>go('Plan')}>Tasks and reminders<Icon name="arrow" size={16}/></button>}</div>
    </>}
  </>
}
export function Change(){
  const {r,focusId}=useRoom()
  const p=r.plans.find(p=>p.id===focusId)
  return p?<Review key={p.id+(p.rev||'')} p={p}/>:<p>This change is not here any more. Recent changes are on the Plan page.</p>
}
