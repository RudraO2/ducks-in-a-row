import {useState} from 'preact/hooks'
import type {Card} from '../../src/shared/room'
import {Icon,Keeper,Sign} from './art'
import {ago,cardOrder,nameOf,useRoom} from './context'
import {CopyText,Form,Grow,Out,Source,val} from './ui'

const KIND={care:['Needs a person','heart'],shield:['Not safe','shield'],question:['Question','chats'],broken:['Connection','plug'],page:['Page is wrong','note']} as const
const KNOWS=new Set<Card['kind']>(['question','care'])

/** The words that go out, with the reason under them. Used in the inbox, at home and inside the chat. */
export function Answer({card:c,short=false}:{card:Card;short?:boolean}){
  const {run,busy}=useRoom()
  const [text,set]=useState(c.answer||''),[keep,learn]=useState(c.kind==='question'&&!c.basis?.length)
  const n=new Set(c.messages.map(m=>m.from||m.who)).size||1
  const sending=busy('answer',c.id)
  return <form class="answer" onSubmit={e=>{e.preventDefault();void run({do:'answer',cardId:c.id,text:text.trim(),keep})}}>
    <Grow label={c.answer&&text===c.answer?'Suggested answer':'Your answer'} value={text} set={set} placeholder={c.kind==='care'?'Write to '+(c.messages[0]?.who||'them'):'Write it once'}/>
    {!!c.basis?.length&&text===c.answer&&<Source basis={c.basis}/>}
    <div class="actions"><button class="dark" disabled={sending||!text.trim()}><Icon name="send" size={17}/>{sending?'Sending…':n>1?`Send to ${n} people`:'Send'}</button>
      <button type="button" disabled={busy('card',c.id)} onClick={()=>run({do:'card',cardId:c.id,to:'dismissed'})}>Discard</button>
      {!short&&c.messages.every(m=>m.channelId==='forward')&&!!text.trim()&&<CopyText share text={text} label="Copy answer"/>}
      {c.kind==='question'&&<label class="remember"><input type="checkbox" checked={keep} onChange={()=>learn(!keep)}/>Answer the next one for me</label>}</div>
  </form>
}
export function CardView({card:c}:{card:Card}){
  const {r,run,busy,go}=useRoom()
  const open=c.state==='open',shield=c.kind==='shield'
  const [edit,change]=useState(false)
  const people=[...new Set(c.messages.map(m=>m.who))],last=c.messages.at(-1)
  const where=[...new Set(c.messages.map(m=>m.channelId))]
  const same=(a:string,b:string)=>a.toLowerCase().replace(/\W/g,'')===b.toLowerCase().replace(/\W/g,'')
  const [label,icon]=KIND[c.kind]
  // Somebody answered it, so why it was open says nothing any more.
  const settled=!open&&c.kind==='question'&&!!c.answer&&c.by!=='Ducks'
  return <article id={'focus-'+c.id} tabIndex={-1} class={'card '+c.kind}>
    <div class="meta"><span class={'chip '+({care:'coral',shield:'coral',broken:'coral',question:'leaf',page:'gold'}[c.kind])}><Icon name={icon} size={14}/>{label}</span>
      {last&&<span class="from">{people.length>2?people.length+' people':people.join(' and ')}{where.map(id=><button key={id} onClick={()=>go('Chats',id)}><Sign kind={r.channels.find(x=>x.id===id)?.kind||'page'} size={14}/>{nameOf(r,id)}</button>)}</span>}
      <time>{ago(c.at)}</time></div>
    <h3>{c.title}</h3>
    {last&&c.messages.length===1&&!same(last.text,c.title)&&<div class="said"><p>{last.text}{last.url&&<> <Out url={last.url}>Open</Out></>}</p></div>}
    {c.messages.length>1&&<details class="said"><summary>{c.messages.length} messages</summary>{c.messages.map(m=><p key={m.id}><b>{m.url?<Out url={m.url}>{m.who}</Out>:m.who}</b>{m.text}</p>)}</details>}
    {!settled&&(!KNOWS.has(c.kind)||!open||!c.basis?.length&&!c.offer)&&<p class="hint">{c.why}</p>}
    {c.fix&&<div class="delta"><small>{c.fix.page}</small><del>{c.fix.from}</del><Icon name="arrow" size={18}/><strong>{c.fix.to}</strong></div>}
    {open&&c.offer&&!edit&&<div class="offer"><p><b>{c.offer.who} already answered:</b> “{c.offer.text}”</p>
      <div class="actions"><button class="dark" disabled={busy('accept',c.id)} onClick={()=>run({do:'accept',cardId:c.id})}><Icon name="check" size={17}/>That is right</button><button onClick={()=>change(true)}>I answer it</button></div></div>}
    {open&&KNOWS.has(c.kind)&&(!c.offer||edit)&&<Answer card={c}/>}
    {!KNOWS.has(c.kind)&&open&&<div class="actions">
      {c.planId&&<button class="dark" onClick={()=>go('Change',c.planId)}>See the corrections<Icon name="arrow" size={17}/></button>}
      {c.fix&&<><CopyText text={c.fix.to}/><Out url={c.fix.url}>Open {c.fix.page}</Out></>}
      {shield&&<button class="danger" disabled={busy('remove-message',c.id)} onClick={()=>run({do:'remove-message',cardId:c.id})}>Remove the message</button>}
      {shield&&c.answer&&<button class="sub" disabled={busy('answer',c.id)} onClick={()=>run({do:'answer',cardId:c.id,text:c.answer!,keep:false})}>Warn {c.messages[0]?.who||'them'}</button>}
      <button disabled={busy('card',c.id)} onClick={()=>run({do:'card',cardId:c.id,to:'done'})}>{c.fix?'I corrected it':'Done'}</button></div>}
    {!open&&<div class="outcome">{c.answer&&<p class="lines">{c.answer}</p>}{c.answer&&KNOWS.has(c.kind)&&<Source basis={c.basis} by={c.by}/>}
      <div class="actions"><span class={'chip '+(c.state==='done'?'leaf':'')}>{c.state==='dismissed'?'Discarded':c.by==='Ducks'?'Answered from your facts':c.by?'Handled by '+c.by:'Handled'}</span>
        {c.helped&&<span class="chip gold"><Icon name="check" size={14}/>It helped</span>}
        {c.answer&&c.messages.some(m=>m.channelId==='forward')&&<CopyText share text={c.answer} label="Copy answer"/>}
        <button disabled={busy('card',c.id)} onClick={()=>run({do:'card',cardId:c.id,to:'open'})}>Open again</button></div></div>}
  </article>
}
export function Inbox(){
  const {r,run,busy,focusId,shared}=useRoom()
  const [done,show]=useState(r.cards.some(c=>c.id===focusId&&c.state!=='open'))
  const cards=r.cards.filter(c=>(c.state!=='open')===done).sort(done?(a,b)=>(b.doneAt||b.at).localeCompare(a.doneAt||a.at):cardOrder)
  return <>
    <div class="between"><div class="tabs">{['Open','Handled'].map((label,i)=><button key={label} aria-pressed={done===!!i} onClick={()=>show(!!i)}>{label}<small>{r.cards.filter(c=>(c.state!=='open')===!!i).length}</small></button>)}</div>
      <button disabled={busy('sync')} onClick={()=>run({do:'sync'})}><Icon name="retry" size={17}/>{busy('sync')?'Reading…':'Read now'}</button></div>
    <details class="panel" open={focusId==='forward'||!!shared&&!focusId}><summary>Somebody asked you somewhere else?</summary>
      <Form submit={d=>run({do:'ask-for',text:val(d,'text')})}>
        <label>Paste what they wrote<textarea id="focus-forward" name="text" required defaultValue={shared}/></label>
        <button class="dark" disabled={busy('ask-for')}>{busy('ask-for')?'Looking…':'Get an answer'}</button>
      </Form>
    </details>
    {cards.length?cards.map(c=><CardView card={c} key={c.id}/>):<div class="calm"><Keeper pose={done?'read':'sleep'} size={150}/><p><b>{done?'Nothing handled yet.':'All quiet.'}</b><br/>{done?'Answers and decisions show up here.':'Nobody waits for you.'}</p></div>}
  </>
}
