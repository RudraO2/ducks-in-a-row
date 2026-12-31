import {useState} from 'preact/hooks'
import {Icon} from './art'
import {mock,safeUrl} from './api'
import {Brand,Form,ErrorLine,val,Roll} from './ui'
import {path,issue,send} from './room-api'
import type {Start} from './room-api'
import {Water} from './water'
import type {Bird} from './water'

export function Welcome(){
  const [form,show]=useState(false),[status,set]=useState(''),[error,fail]=useState('')
  const [changed,move]=useState(false),[facts,list]=useState<string[]>([])
  const last=localStorage.getItem('last-room')
  const shared=new URLSearchParams(location.search).get('text')
  async function start(input:Start){
    fail('');set('Getting the room ready…');list([])
    try{
      const {room}=await send(input,event=>{
        if(event.type==='say')set(event.text)
        if(event.type==='fact')list(f=>[event.fact.topic+' · '+(event.fact.value||'Open'),...f].slice(0,4))
      })
      location.assign(path('desk',room.id)+(shared?(mock?'&':'?')+'text='+encodeURIComponent(shared):''))
    }catch(e){fail(issue(e));set('')}
  }
  const birds:Bird[]=[{id:'d',kind:'discord',name:'Discord',label:'9 pm'},{id:'t',kind:'telegram',name:'Telegram',label:'9 pm'},
    {id:'w',kind:'whatsapp',name:'WhatsApp',label:changed?'9 pm':'8 pm',away:!changed}]
  return <main class="landing">
    <header class="mast"><Brand/><div class="actions">
      {last?.startsWith('/desk/')&&<a href={last}>Last room</a>}
      <a class="sub" href={path('check')}><Icon name="link" size={18}/>Just check a link</a></div></header>
    <section class="pitch">
      <div class="invitation">
        <h1>Change it once.<br/><em>Keep every place<br class="wide"/> in sync.</em></h1>
        <p>Run your event from one list of facts. Correct old posts and answer questions wherever people ask.</p>
        {shared&&<p>Open a room to answer the shared message.</p>}
        {status?<div class="stack" role="status"><strong>{status}</strong>{facts.map(f=><span key={f}>{f}</span>)}</div>:form?
        <Form submit={data=>{
          const link=safeUrl(val(data,'link').replace(/^(?!https?:\/\/)/i,'https://'))
          if(!link)return fail('Enter the full web address of your event.')
          const text=val(data,'pasted')
          start({link,title:val(data,'title')||undefined,pasted:text?[{label:'Event post',text}]:undefined})
        }}>
          <label>Event link<input name="link" inputMode="url" required placeholder="https://…"/></label>
          <details><summary>Add a title or paste a post</summary><label>Event title<input name="title"/></label><label>Post<textarea name="pasted"/></label></details>
          {mock&&<small>Sample mode uses a made-up event.</small>}
          <div class="actions"><button class="cta">Start my room <Icon name="arrow"/></button><button type="button" onClick={()=>{show(false);fail('')}}>Back</button></div>
        </Form>:<div class="doors">
          <button class="cta" onClick={()=>start({practice:true})}>Try it on a practice event <Icon name="arrow"/></button>
          <button class="sub" onClick={()=>show(true)}><Icon name="link" size={19}/>Start from my event’s link</button>
        </div>}
        <ErrorLine text={error}/>
      </div>
      <div class="illustration"><Water birds={birds} large/></div>
    </section>
    <section class="example">
      <div><h2>One deadline, three places</h2><p>Each duck is a place. {changed?'All three now say 9 pm.':'WhatsApp still says 8 pm.'}</p></div>
      <div class="ticket"><span>Submit by</span><del>8 pm</del><Icon name="arrow"/><b><Roll value="9 pm"/></b></div>
      <button class="dark" onClick={()=>move(!changed)}>{changed?'Reset example':'Update WhatsApp'} <Icon name={changed?'retry':'arrow'}/></button>
    </section>
  </main>
}
