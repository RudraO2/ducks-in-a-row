import {useEffect,useRef,useState} from 'preact/hooks'
import type {Card} from '../../src/shared/room'
import {Icon} from './art'
import {useRoom,nameOf} from './context'
import {CopyText,date,Form,Out,Source,val} from './ui'

function CardView({card:c}:{card:Card}){
  const {r,run,busy,focusId}=useRoom()
  const open=c.state==='open',shield=c.kind==='shield',care=c.kind==='care'
  const [answer,edit]=useState(c.answer||'')
  const label={shield:'Safety check',care:'Needs help',question:'Question',broken:'Delivery issue',page:'Page to fix'}[c.kind]
  return <article class={'inCard stack '+c.kind}>
    <div class="between"><strong class="actions">
      {shield||care?<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
        <path d={shield?'M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM12 7v6m0 2v2':'M12 21 3 12C-3 4 8 0 12 7 16 0 27 4 21 12Z'}/></svg>:<Icon name="note"/>}
      {label}</strong><small>{date(c.at,r.zone)}</small></div>
    <h3>{c.title}</h3><p>{c.why}</p>
    {!!c.messages.length&&<details><summary>{c.messages.length===1&&c.messages[0].channelId==='forward'?'Forwarded message':(c.messages.length===1?c.messages[0].who:c.messages.length+' people')+' · '+[...new Set(c.messages.map(m=>nameOf(r,m.channelId)))].join(', ')}</summary>
      {c.messages.map(m=><blockquote key={m.id}><Out url={m.url}>{m.who} · {nameOf(r,m.channelId)}</Out><p>{m.text}</p></blockquote>)}
    </details>}
    {c.fix&&<><del>{c.fix.from}</del><b>{c.fix.to}</b><div class="actions"><CopyText text={c.fix.to}/><Out url={c.fix.url}>Open {c.fix.page}</Out></div></>}
    {open&&(care||c.kind==='question')?<Form submit={d=>run({do:'answer',cardId:c.id,text:answer.trim(),keep:d.has('keep')})}>
      <label>{care?'Reply to the person':'Answer everyone'}<textarea value={answer} required onInput={e=>edit(e.currentTarget.value)}/></label>
      {answer&&<Source basis={answer===c.answer?c.basis:undefined} by="you"/>}
      {!care&&<label><input type="checkbox" name="keep"/>Save this answer as a note</label>}
      <div class="actions"><button class="dark" disabled={busy||!answer.trim()}>Send to {c.messages.length||1} {c.messages.length>1?'people':'person'}</button>
        {answer.trim()&&focusId===c.id&&<CopyText share text={answer} label="Copy answer"/>}</div>
    </Form>:c.answer&&<><p>{c.answer}</p><Source basis={c.basis} by={c.by}/><CopyText share text={c.answer} label="Copy answer"/></>}
    <div class="actions">
      {shield&&open&&<button class="danger" disabled={busy} onClick={()=>run({do:'remove-message',cardId:c.id})}>Remove message</button>}
      {open&&<button class="sub" disabled={busy} onClick={()=>run({do:'card',cardId:c.id,to:'done'})}>{c.fix?'I pasted it':'Mark done'}</button>}
      <button disabled={busy} onClick={()=>run({do:'card',cardId:c.id,to:open?'dismissed':'open'})}>{open?'Dismiss':'Reopen'}</button>
    </div>
  </article>
}
export function Inbox(){
  const {r,run,busy,focusId,shared}=useRoom()
  const [done,show]=useState(r.cards.some(c=>c.id===focusId&&c.state!=='open'))
  const cards=r.cards.filter(c=>(c.state!=='open')===done).sort((a,b)=>Number(b.id===focusId)-Number(a.id===focusId))
  return <>
    <div class="between"><label><input type="checkbox" disabled={busy} checked={r.settings.auto} onChange={()=>run({do:'settings',auto:!r.settings.auto})}/>Answer from facts and notes</label>
    <button class="sub" disabled={busy} onClick={()=>run({do:'sync'})}><Icon name="retry" size={17}/>Read posts</button></div>
    <details class="panel" open={!!shared&&!focusId}><summary>Ask for someone</summary>
      <Form submit={d=>run({do:'ask-for',text:val(d,'text')})}>
        <label>Message from WhatsApp or another place<textarea name="text" required defaultValue={shared}/></label>
        <button class="cta" disabled={busy}>Get an answer</button>
      </Form>
    </details>
    <div class="switches">{['Open','Handled'].map((label,i)=><button key={label} aria-pressed={done===!!i} onClick={()=>show(!!i)}>{label} ({r.cards.filter(c=>(c.state!=='open')===!!i).length})</button>)}</div>
    {cards.length?cards.map(c=><CardView card={c} key={c.id}/>):<p>No {done?'handled':'open'} cards.</p>}
  </>
}
export function Chat(){
  const {r,busy,run,go}=useRoom()
  const places=r.channels.filter(c=>['discord','telegram','whatsapp'].includes(c.kind))
  const [selected,select]=useState(''),[text,edit]=useState(''),[pending,set]=useState('')
  const active=places.find(c=>c.id===selected)||places[0]
  const list=useRef<HTMLDivElement>(null)
  const messages=[...(r.chat||[]),...r.posts.filter(p=>p.state!=='failed')].filter(m=>m.channelId===active?.id).sort((a,b)=>a.at.localeCompare(b.at))
  useEffect(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight},[active?.id,messages.length,pending])
  if(!active)return <p>Connect a practice place to try the chat.</p>
  return <div class="chat stack">
    <div class="between"><h2>Practice chat</h2><span class="dot">Local</span></div>
    <div class="switches">{places.map(c=><button key={c.id} aria-pressed={active.id===c.id} onClick={()=>select(c.id)}>{c.kind==='whatsapp'?'WhatsApp':c.kind[0].toUpperCase()+c.kind.slice(1)}</button>)}</div>
    <div ref={list} class="messages" aria-live="polite">
      {messages.map(m=>{
        const post='mentions' in m
        const card=post?r.cards.find(c=>c.messages.some(x=>x.id===m.replyTo)):undefined
        const recipient=post&&m.replyTo&&r.chat?.find(x=>x.id===m.replyTo)?.who
        return <div key={m.id} class={'bubble'+(post?' mine':'')}>
          <div class="between"><b>{!post&&<span class="initial" aria-hidden="true">{m.who[0]}</span>}{post?r.title:m.who}</b><small>{new Date(m.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</small></div>
          {recipient&&<small class="to">Reply to {recipient}</small>}
          <p key={m.text}>{m.text}</p>
          {post&&!!m.before?.length&&<details><summary>Edited</summary><del>{m.before.at(-1)?.text}</del></details>}
          {post&&m.kind==='answer'&&<Source basis={card?.basis} by={card?.by}/>}
        </div>
      })}
      {pending&&<div class="bubble"><b>You</b><p>{pending}</p></div>}
    </div>
    <Form submit={async()=>{
      if(!text.trim())return
      const sent=text.trim();set(sent);edit('')
      const done=await run({do:'say',channelId:active.id,who:'You',text:sent})
      if(!done)edit(sent)
      set('')
    }}>
      <button type="button" class="suggest" onClick={()=>edit('When do we submit?')}>“When do we submit?”</button>
      <label>Speak as a participant<div class="compose"><input required value={text} placeholder="Type a message" onInput={e=>edit(e.currentTarget.value)}/><button class="dark" disabled={busy||!text.trim()} aria-label="Send message"><Icon name="arrow"/></button></div></label>
    </Form>
    <button onClick={()=>go('Inbox')}>See cards in inbox <Icon name="arrow" size={17}/></button>
  </div>
}
