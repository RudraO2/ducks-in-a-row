import {useState} from 'preact/hooks'
import type {Room,Vote} from '../../src/shared/room'
import {COLORS,Icon,Keeper,Sign} from './art'
import {isOff,left,nameOf,useRoom} from './context'
import {CopyText,Form,Out,Roll,val} from './ui'

const total=(v:Vote)=>v.options.map((_,i)=>v.places.reduce((n,p)=>n+(p.counts[i]||0),0))
const kindOf=(r:Room,id:string)=>r.channels.find(c=>c.id===id)?.kind||'page'
export const needsDecision=(v:Vote)=>v.state==='closed'&&v.picked===undefined

/** Each bar is made of the channels, so one look shows who voted where. */
export function VoteCard({v}:{v:Vote}){
  const {r,run,busy}=useRoom()
  const [sure,ask]=useState(false)
  const sums=total(v),all=sums.reduce((a,b)=>a+b,0),most=Math.max(1,...sums)
  const top=all?sums.flatMap((n,i)=>n===Math.max(...sums)?[i]:[]):[]
  const best=top.length===1?top[0]:undefined
  const open=v.state==='open',decided=v.picked!==undefined,waiting=busy('vote',v.id)
  const failed=v.places.filter(p=>p.state==='failed'),hand=v.places.filter(p=>p.state==='hand')
  const used=v.places.filter(p=>p.state==='done'&&(p.channelId!=='public'||p.counts.some(Boolean)))
  const choose=(option:number)=>run({do:'vote',voteId:v.id,to:'settle',option})
  return <article class="card vote" id={'focus-'+v.id} tabIndex={-1}>
    <div class="meta"><span class={'chip '+(open?'leaf':decided?'':'gold')}><Icon name="vote" size={15}/>{open?'Vote':decided?'Decided':best===undefined?all?'A tie':'Nobody voted':'The vote is over'}</span>
      <span><Roll value={all}/> {all===1?'vote':'votes'}</span><time>{open?'closes in '+left(v.closes):''}</time></div>
    <h3>{v.question}</h3>
    <ol class="bars">{v.options.map((o,i)=><li key={o} class={(decided?v.picked===i:best===i)?'best':''}>
      <span class="bar" aria-hidden="true">{v.places.map(p=>p.counts[i]?<i key={p.channelId} style={{width:p.counts[i]!/most*100+'%',background:COLORS[kindOf(r,p.channelId)]}}/>:null)}</span>
      <b>{o}</b><span class="n"><Roll value={sums[i]!}/></span>
      {needsDecision(v)&&i!==best&&<button class="small" disabled={waiting} onClick={()=>choose(i)}>Choose this</button>}
    </li>)}</ol>
    <div class="legend">{used.map(p=><span key={p.channelId}><i style={{background:COLORS[kindOf(r,p.channelId)]}}/>{p.channelId==='public'?'Event page':nameOf(r,p.channelId)} {p.counts.reduce((a,b)=>a+b,0)}{p.url&&<Out url={p.url}><span class="srOnly">Open the poll</span></Out>}</span>)}</div>
    {used.filter(p=>p.note).map(p=><p class="hint warn" key={p.channelId}>{nameOf(r,p.channelId)}: {p.note}</p>)}
    {open&&!!failed.length&&<div class="between"><p class="warn">{failed.map(p=>nameOf(r,p.channelId)+': '+p.note).join('. ')}</p><button class="sub small" disabled={waiting} onClick={()=>run({do:'vote',voteId:v.id,to:'retry'})}><Icon name="retry" size={16}/>Try again</button></div>}
    {open&&hand.map(p=><div class="between" key={p.channelId}><span class="from"><Sign kind={kindOf(r,p.channelId)} size={16}/>{nameOf(r,p.channelId)} has no polls. Paste the link to vote.</span>
      <span class="actions"><CopyText text={p.text||''}/><button class="sub small" disabled={waiting} onClick={()=>run({do:'vote',voteId:v.id,to:'pasted',channelId:p.channelId})}>I pasted it</button></span></div>)}
    {!decided&&<div class="actions">
      {open?<button class="sub" disabled={waiting} onClick={()=>run({do:'vote',voteId:v.id,to:'close'})}>{waiting?'Counting…':'Close it now'}</button>:
        best!==undefined&&<button class="cta" disabled={waiting} onClick={()=>choose(best)}>{waiting?'Writing the news…':<>Go with “{v.options[best]}”<Icon name="arrow" size={18}/></>}</button>}
      {sure?<button class="danger" disabled={waiting} onClick={()=>run({do:'vote',voteId:v.id,to:'drop'})}>Yes, throw it away</button>:<button onClick={()=>ask(true)}>Throw away</button>}
    </div>}
    {needsDecision(v)&&best!==undefined&&<p class="hint">{v.factId?'It becomes the new fact, and you see the message before anybody else does.':'It becomes a fact that answers questions, and you see the message first.'}</p>}
  </article>
}

const TIMES=[[60,'1 hour'],[180,'3 hours'],[720,'12 hours'],[1440,'1 day'],[4320,'3 days']] as const
export function AskAll(){
  const {r,run,busy,go}=useRoom()
  const [answers,set]=useState(['',''])
  const chats=r.channels.filter(c=>c.kind!=='page'&&!isOff(c)&&c.state!=='pairing')
  const [off,leave]=useState<string[]>([])
  const wide=chats.filter(c=>!off.includes(c.id))
  if(!chats.length)return <div class="calm"><Keeper pose="bridge" size={150}/><p>Connect a channel first. Then everybody there can vote.</p><button class="cta" onClick={()=>go('Channels')}>Connect a channel</button></div>
  return <Form className="sheet stack" submit={async(d,form)=>{
    const done=await run({do:'ask-all',question:val(d,'question'),options:answers.filter(a=>a.trim()),minutes:Number(val(d,'time')),channelIds:wide.map(c=>c.id),...(val(d,'fact')&&{factId:val(d,'fact')})})
    if(done){form.reset();set(['','']);go('Home',done.voteId)}
  }}>
    <label>Question<input name="question" required maxLength={200} placeholder="When should lunch be?"/></label>
    <fieldset class="answers"><legend>Answers</legend>{answers.map((a,i)=><input key={i} value={a} maxLength={55} required={i<2} aria-label={'Answer '+(i+1)} placeholder={['1:30 pm','2 pm'][i]||'One more'} onInput={e=>{
      const next=answers.map((x,j)=>i===j?e.currentTarget.value:x)
      set(next.length<10&&next.every(x=>x.trim())?[...next,'']:next)
    }}/>)}</fieldset>
    <div class="two"><label>Open for<select name="time" defaultValue="180">{TIMES.map(([m,t])=><option value={m} key={m} selected={m===180}>{t}</option>)}</select></label>
      <label>The winner decides<select name="fact"><option value="">Something new</option>{r.facts.map(f=><option key={f.id} value={f.id}>{f.topic}</option>)}</select></label></div>
    <div class="chips" role="group" aria-label="Goes to">{chats.map(c=><button type="button" class="pick" key={c.id} aria-pressed={!off.includes(c.id)} onClick={()=>leave(off.includes(c.id)?off.filter(x=>x!==c.id):[...off,c.id])}><Sign kind={c.kind} size={16}/>{c.name}{c.mode==='hand'&&<small>you paste the link</small>}</button>)}</div>
    <button class="cta" disabled={busy('ask-all')||!wide.length}>{busy('ask-all')?'Asking…':'Ask everybody'}<Icon name="vote" size={18}/></button>
  </Form>
}
