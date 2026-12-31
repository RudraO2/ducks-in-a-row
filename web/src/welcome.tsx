import {useState} from 'preact/hooks'
import {Icon,Keeper} from './art'
import {mock,safeUrl} from './api'
import {Brand,Form,ErrorLine,val} from './ui'
import {path,issue,send} from './room-api'
import type {Start} from './room-api'
import {Row} from './water'
import type {Place} from './water'

export function Welcome(){
  const [form,show]=useState(false),[status,set]=useState(''),[error,fail]=useState('')
  const [changed,move]=useState(false),[facts,list]=useState<string[]>([])
  const last=localStorage.getItem('last-room')
  const shared=new URLSearchParams(location.search).get('text')
  async function start(input:Start){
    fail('');set('Getting your desk ready…');list([])
    try{
      const {room}=await send(input,event=>{
        if(event.type==='say')set(event.text)
        if(event.type==='fact')list(f=>[event.fact.topic+': '+(event.fact.value||'not decided'),...f].slice(0,4))
      })
      location.assign(path('desk',room.id)+(shared?(mock?'&':'?')+'text='+encodeURIComponent(shared):''))
    }catch(e){fail(issue(e));set('')}
  }
  const time=changed?'9 pm':'8 pm'
  const boats:Place[]=[{id:'d',kind:'discord',name:'Discord',label:'9 pm'},{id:'t',kind:'telegram',name:'Telegram',label:time,away:!changed},{id:'w',kind:'whatsapp',name:'WhatsApp',label:time,away:!changed}]
  const doors=()=><div class="doors">
    <button class="cta" disabled={!!status} onClick={()=>{window.scrollTo(0,0);void start({practice:true})}}>Try a practice event<Icon name="arrow" size={19}/></button>
    <button class="sub" disabled={!!status} onClick={()=>{window.scrollTo(0,0);show(true);requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.invitation input')?.focus())}}>Start with my event</button>
  </div>
  return <main class="landing">
    <header class="mast"><Brand/><div class="actions">
      {last?.startsWith('/desk/')&&<a href={last}>My desk</a>}
      <a href={path('check')}>Check a link</a></div></header>
    <section class="pitch">
      <div class="invitation">
        <h1>Say it once.<br/>Everyone hears it.</h1>
        <p>Ducks in a Row looks after the chats of your hackathon or meetup. It answers what you already decided, corrects old posts when plans change, and brings you the people who need a person.</p>
        {shared&&!status&&<p>Open a desk to answer the message you shared.</p>}
        {status?<div class="stack" role="status"><strong><span class="spin" style={{display:'inline-block',verticalAlign:'-3px',marginRight:'9px'}}/>{status}</strong>{facts.map(f=><span key={f}>{f}</span>)}</div>:form?
        <Form submit={data=>{
          const typed=val(data,'link'),text=val(data,'pasted')
          const link=typed?safeUrl(typed.replace(/^(?!https?:\/\/)/i,'https://')):undefined
          if(typed&&!link)return fail('That does not look like a web address.')
          if(!link&&!text)return fail('Add the link of your event, or paste its announcement.')
          void start({link,pasted:text?[{label:'Event post',text}]:undefined})
        }}>
          <label>Link of your event<input name="link" inputMode="url" placeholder="https://…"/></label>
          <label>No page yet? Paste the announcement<textarea name="pasted" rows={4}/></label>
          {mock&&<small>Sample mode uses a made-up event.</small>}
          <div class="actions"><button class="cta">Open my desk<Icon name="arrow" size={19}/></button><button type="button" onClick={()=>{show(false);fail('')}}>Back</button></div>
        </Form>:doors()}
        <ErrorLine text={error}/>
      </div>
      <div class="stage">
        <Keeper pose={changed?'party':'announce'} size={340} className="bridge"/>
        <Row boats={boats} large/>
        <div class="order demo"><span>{changed?'All three say 9 pm now.':'“Deadline is 9 pm now. Tell everyone.”'}</span>
          <button class={changed?'sub':'dark'} onClick={()=>move(!changed)}>{changed?'Again':'Do it'}<Icon name={changed?'retry':'check'} size={17}/></button></div>
      </div>
    </section>
    <section class="scenes"><div>
      <h2>Four chats, one deadline, and the same question forty times.</h2>
      <div class="scene"><Keeper pose="read" size={150}/><div><h3>It answers what you decided</h3><p>In seconds, in their language, with a link to where it says so. Only when one of your facts proves it.</p></div>
        <div class="talk"><p><b>Isha</b>entry kab tak hai?</p><p class="mine">Sunday, 9 pm tak. Form event page par hai.<br/><small>From: Event page</small></p></div></div>
      <div class="scene"><Keeper pose="think" size={150}/><div><h3>It never guesses</h3><p>Nobody decided yet? You get one card for everybody who asked. Answer once, and the next person gets it at once.</p></div>
        <div class="talk"><p><b>Ravi</b>can we be 5 people in one team?</p><span class="chip gold">Waits for you, 2 people asked</span></div></div>
      <div class="scene"><Keeper pose="rescue" size={150}/><div><h3>It stays with people</h3><p>Somebody stuck stays on your list until they say that it works. An answer that was sent is not the end.</p></div>
        <div class="talk"><p><b>Meera</b>the upload keeps failing, thinking of dropping out</p><p class="mine">Export it as MP4 and try once more. We are here until it works.</p><p><b>Meera</b>it went through!!</p><span class="chip leaf">Solved</span></div></div>
      <div class="scene"><Keeper pose="shield" size={150}/><div><h3>It leaves the rest alone</h3><p>Friends talking to friends get no bot in the middle. You see every message, and why nothing was said.</p></div>
        <div class="talk"><p><b>Leo</b>good luck everyone, may your boats float</p><span class="chip">Left alone</span><p><b>Nitro Gifts</b>FREE nitro, claim now</p><span class="chip coral">Not safe</span></div></div>
    </div></section>
    <section class="closing"><Keeper pose="wave" size={170}/><h2>Try it before you trust it.</h2><p>The practice event has made-up people who ask, complain and answer back.</p>{doors()}</section>
  </main>
}
