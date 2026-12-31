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
  const doors=(end=false)=><div class="doors">
    <button class="cta" disabled={!!status} onClick={()=>{if(end)window.scrollTo(0,0);start({practice:true})}}>Try it on a practice event <Icon name="arrow"/></button>
    <button class="sub" disabled={!!status} onClick={()=>{show(true);requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.invitation input')?.focus())}}><Icon name="link" size={19}/>Start with my own event</button>
  </div>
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
          const typed=val(data,'link'),text=val(data,'pasted')
          const link=typed?safeUrl(typed.replace(/^(?!https?:\/\/)/i,'https://')):undefined
          if(typed&&!link)return fail('That does not look like a web address.')
          if(!link&&!text)return fail('Add the link of your event, or paste its announcement.')
          start({link,pasted:text?[{label:'Event post',text}]:undefined})
        }}>
          <label>Event link<input name="link" inputMode="url" placeholder="https://…"/></label>
          <label>No page yet? Paste the announcement<textarea name="pasted" rows={4}/></label>
          {mock&&<small>Sample mode uses a made-up event.</small>}
          <div class="actions"><button class="cta">Start my room <Icon name="arrow"/></button><button type="button" onClick={()=>{show(false);fail('')}}>Back</button></div>
        </Form>:doors()}
        <ErrorLine text={error}/>
      </div>
      <div class="illustration"><Water birds={birds} large/></div>
    </section>
    <section class="example">
      <div><h2>One deadline, three places</h2><p>Each duck is a place. {changed?'All three now say 9 pm.':'WhatsApp still says 8 pm.'}</p></div>
      <div class="ticket"><span>Submit by</span><del>8 pm</del><Icon name="arrow"/><b><Roll value="9 pm"/></b></div>
      <button class="dark" onClick={()=>move(!changed)}>{changed?'Reset example':'Update WhatsApp'} <Icon name={changed?'retry':'arrow'}/></button>
    </section>
    <section class="story">
      <div class="opening"><h2>Running an event is a headache.<br/>It is not your fault.</h2>
        <p>The deadline lives on the event page, the listing, the slides, three chats and in somebody’s memory. Then it moves by one hour, at night, and a hundred people ask the same question.</p>
      </div>
      <div class="scene"><div><h3>Change a fact once</h3><p>You see every old post it will correct, and approve once.</p></div>
        <div class="sceneWords"><b>#announcements · Correct the old post</b>
          <del>Send your boat by 8 pm.</del><strong>Send your boat by 9 pm.</strong>
          <b>Paper Boat group · New post</b><p>One more hour to finish. Entries close at 9 pm.</p></div>
      </div>
      <div class="scene"><div><h3>People ask, facts answer</h3><p>A reply goes out only when something you decided proves it.</p></div>
        <div class="sceneWords"><p class="askSample">Isha · What time do entries close?</p>
          <div class="replySample">Send your boat by 9 pm.<div class="basis">Event page · “Entries close at 9 pm.”</div></div></div>
      </div>
      <div class="scene"><div><h3>It never guesses</h3><p>Undecided questions come to you, one card for everybody who asked.</p></div>
        <div class="sceneWords"><b>Can we have five people in a team?</b>
          <p>No one has decided yet.</p><strong class="waitingSample">In the organiser’s inbox · 2 people asked</strong></div>
      </div>
      <div class="scene"><div><h3>Nothing is lost</h3><p>A failed channel tries again. What only you can edit waits on a list.</p></div>
        <div class="sceneWords"><div class="between"><b>Telegram</b><del>Send failed</del><strong><Icon name="check"/> Sent on retry</strong></div>
          <div class="between"><b>WhatsApp</b><span>Waiting for you to paste</span></div>
          <p>Entries close at 9 pm.</p></div>
      </div>
      <div class="closing"><p>Some places have no door for a tool like this. You get the words to paste, and it remembers that you still have to.</p>{doors(true)}</div>
    </section>
  </main>
}
