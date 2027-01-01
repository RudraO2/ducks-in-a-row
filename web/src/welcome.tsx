import {useEffect,useRef,useState} from 'preact/hooks'
import {Icon,Keeper,Sign} from './art'
import {mock,safeUrl} from './api'
import {Brand,Form,ErrorLine,val} from './ui'
import {path,issue,send} from './room-api'
import type {Start} from './room-api'
import {Row} from './water'
import type {Place} from './water'

import './landing.css'

const apps=['discord','whatsapp','telegram','slack'] as const
const names=['Discord','WhatsApp','Telegram','Slack']
const questions=['when is it due?','can i join solo?','submission kab tak hai?','what time?','team size?']
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches

function Night(){
  const [step,tick]=useState(0)
  const picture=useRef<HTMLButtonElement>(null)
  const [visible,setVisible]=useState(false)
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting))
    observer.observe(picture.current!)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if(!visible)return
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    let timer:number
    function schedule(){
      clearTimeout(timer)
      if(media.matches)tick(s=>s%2?s:s+1)
      else timer=window.setTimeout(()=>tick(s=>s+1),step%2?1600:1050)
    }
    schedule()
    media.addEventListener('change',schedule)
    return ()=>{clearTimeout(timer);media.removeEventListener('change',schedule)}
  },[step,visible])
  const current=Math.floor(step/2)
  // Alternate slots so an answered message stays in place as the next one arrives.
  const slots=current%2?[current,current-1]:[current-1,current]
  return <button ref={picture} class="lp-night" aria-label="Next question" onClick={()=>tick((current+1)*2)}>
    <span class="lp-moon"/>
    {[12,27,79,91,7,85,20,70,47,95,6,75].map((x,i)=><i key={i} style={{left:x+'%',top:[25,14,22,40,56,68,77,8,6,58,38,80][i]+'%'}}/>)}
    <span class="lp-phone">03:04</span>
    {slots.map(n=>{
      const index=(n+3)%3
      return <span class="lp-message" key={n}><Sign kind={apps[index]} plain size={25}/>
        <span>{questions[index]}{(n<current||step%2===1||reduced())&&<small><Icon name="check" size={16}/> Answered in 3 s</small>}</span>
      </span>
    })}
    <Keeper pose="sleep" size={310}/>
  </button>
}

function Film({close}:{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  const [playing,play]=useState(false)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog class="lp-film" aria-label="Watch the film" ref={ref} onClose={close}>
    <button class="lp-close" aria-label="Close film" onClick={()=>ref.current?.close()}>×</button>
    {playing?<iframe title="Ducks in a Row" src="https://www.youtube-nocookie.com/embed/z4yoQ2uDd28?autoplay=1&rel=0" allow="autoplay; fullscreen; picture-in-picture"/>:
      <button class="lp-poster" aria-label="Play film" onClick={()=>play(true)}><img src="/film.jpg" alt=""/><Play/></button>}
  </dialog>
}

function Play(){
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z"/></svg>
}

export function Welcome(){
  const [form,show]=useState(false),[status,set]=useState(''),[error,fail]=useState('')
  const [changed,move]=useState(false),[facts,list]=useState<string[]>([])
  const [film,watch]=useState(false)
  useEffect(()=>{
    if(error)document.querySelector('.lp-invite [role=alert]')?.scrollIntoView({block:'nearest'})
  },[error])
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
  const boats:Place[]=apps.map((kind,i)=>({
    id:kind,kind,name:names[i],label:changed?'Yes, up to 5':'No, 4 at most',away:!changed
  }))
  const doors=()=><div class="lp-doors">
    <div class="lp-actions">
      <button class="lp-primary" disabled={!!status} onClick={()=>{window.scrollTo(0,0);void start({practice:true})}}>Try it now, no login<Icon name="arrow" size={20}/></button>
      <button class="lp-watch" onClick={()=>watch(true)}><Play/>Watch the film, 2:28</button>
    </div>
    <button class="lp-link" disabled={!!status} onClick={()=>{
      show(true)
      requestAnimationFrame(()=>{
        document.querySelector('.lp-invite form')?.scrollIntoView({block:'nearest'})
        document.querySelector<HTMLInputElement>('.lp-invite input')?.focus()
      })
    }}>Start with my event</button>
  </div>
  return <main class="lp-main">
    <header class="lp-wrap lp-header"><Brand/><nav class="lp-actions">
      {last?.startsWith('/desk/')&&<a href={last}>My desk</a>}
      <a href={path('check')}>Check a link</a></nav></header>
    <section class="lp-wrap lp-hero">
      <div class="lp-invite">
        <h1>The community manager that works <em>while you sleep.</em></h1>
        <p>Running a hackathon is a headache, but so is any other community event you try to host. Set this up one time, and it takes care of your Discord, WhatsApp, Telegram and Slack.</p>
        {shared&&!status&&<p>Open a desk to answer the message you shared.</p>}
        {status?<div class="lp-stack" role="status"><strong>{status}</strong>{facts.map(f=><span key={f}>{f}</span>)}</div>:form?
        <Form className="lp-stack" submit={data=>{
          const typed=val(data,'link'),text=val(data,'pasted')
          const link=typed?safeUrl(typed.replace(/^(?!https?:\/\/)/i,'https://')):undefined
          if(typed&&!link)return fail('That does not look like a web address.')
          if(!link&&!text)return fail('Add the link of your event, or paste its announcement.')
          void start({link,pasted:text?[{label:'Event post',text}]:undefined})
        }}>
          <label>Link of your event<input name="link" inputMode="url" placeholder="https://…"/></label>
          <label>No page yet? Paste the announcement<textarea name="pasted" rows={4}/></label>
          {mock&&<small>Sample mode uses a made up event.</small>}
          <div class="lp-actions"><button class="lp-primary">Open my desk<Icon name="arrow" size={19}/></button><button type="button" onClick={()=>{show(false);fail('')}}>Back</button></div>
        </Form>:doors()}
        <ErrorLine text={error}/>
      </div>
      <Night/>
    </section>
    <Comparison/>
    <Chat/>
    <section class="lp-wrap lp-block lp-ravi">
      <h2>It goes back to people.</h2>
      <div class="lp-person">
        <Keeper pose={changed?'party':'think'} size={205}/>
        <div aria-live="polite"><div class="lp-bubble"><b>Ravi</b>can we be 5 people in one team?</div>
        {changed&&<div class="lp-reply">Update: yes, a team can have up to 5 people.</div>}</div>
      </div>
      <Row boats={boats} large/>
      <button class="lp-green" onClick={()=>move(!changed)}>{changed?'Again':'Teams can have up to 5 people now. Tell everyone.'}<Icon name={changed?'retry':'arrow'}/></button>
    </section>
    <Communities/>
    <section class="lp-proof"><div class="lp-wrap">
      <h2><em>144 of 144</em> answers right again after the rules changed.</h2>
      <div><p>Another model wrote 36 made up communities. These are the last four, three runs each. One careful prompt with the same model got 138.</p>
      <a href="https://github.com/RudraO2/ducks-in-a-row/blob/main/docs/BENCHMARK.md">Every round and every miss <Icon name="external" size={18}/></a>
      <p>Slack, web pages and web search run through Produck.</p></div>
    </div></section>
    <section class="lp-wrap lp-block lp-end"><Keeper pose="wave" size={200}/><h2>Set it up one time. It takes care of your community.</h2>{doors()}</section>
    {film&&<Film close={()=>watch(false)}/>}
  </main>
}

const prompts=['when does it close?','submission kab tak hai?','can i enter alone?','good luck everyone','You won a free iPhone, claim it now']
function Chat(){
  const [{index,id},ask]=useState({index:0,id:0})
  const [answer,decide]=useState('')
  return <section class="lp-mint"><div class="lp-wrap lp-demo">
    <div><h2>Ask it something.</h2>
      <div class="lp-options">{prompts.map((q,i)=><button key={q} aria-pressed={index===i} onClick={()=>{ask({index:i,id:id+1});decide('')}}>{q}</button>)}</div>
    </div>
    <div class="lp-chat" aria-live="polite"><div key={id}>
      <div class="lp-bubble"><b>{['Noor','Sana','Ana','Leo','Nitro Gifts'][index]}</b>{prompts[index]}</div>
      {index<2?<div class="lp-reply">{index?'1 Jan 2027, 8:00 pm IST tak.':'1 Jan 2027, 8:00 pm IST.'}
        <small>Answered in {index?2:3} s</small>{!index&&<small>From: Submissions close</small>}</div>:
      index===2?answer?<><div class="lp-reply">{answer}</div><div class="lp-bubble"><b>Mei</b>{prompts[2]}</div><div class="lp-reply">{answer}<small>You answered once</small></div></>:
        <div class="lp-reply">Waits for you<div class="lp-actions">{['Yes','No'].map(a=><button class="lp-green" key={a} onClick={()=>decide(a)}>{a}</button>)}</div></div>:
      index===3?<small>Left alone, 0 AI calls</small>:<div class="lp-danger">Not safe <strong>CAUGHT</strong></div>}
    </div></div>
  </div></section>
}

const communities=[
  ['Hackathon',prompts[0],'1 Jan 2027, 8:00 pm IST.'],
  ['College fest','is the pass valid for both days?','Yes, one pass covers both days.'],
  ['Gaming server','scrim moved?','Yes, it starts at 9 pm now.'],
  ['Workshop','do i need to install anything?','Yes, Python 3.12. The link is in the invite.']
]
function Communities(){
  const [selected,choose]=useState(0)
  return <section class="lp-mint"><div class="lp-wrap lp-demo">
    <div><h2>Any community.</h2>
      <div class="lp-choices">{communities.map(([name],i)=><button key={name} aria-pressed={selected===i} onClick={()=>choose(i)}>{name}{selected===i&&<Icon name="arrow"/>}</button>)}</div>
    </div>
    <div class="lp-chat lp-community" aria-live="polite"><div key={selected}>
      <Sign kind={apps[selected]} size={42} plain/>
      <div class="lp-bubble">{communities[selected][1]}</div>
      <div class="lp-reply">{communities[selected][2]}</div>
    </div></div>
  </div></section>
}

const scenes=['Announce it','The date changes','3:04 in the night']
const totals=[6,10,14]
const replies=['1 Jan','Yes','1 Jan tak','8 pm IST']
function Comparison(){
  const stage=useRef<HTMLDivElement>(null)
  const [split,slide]=useState(50)
  const [scene,select]=useState(0)
  const [beat,setBeat]=useState(12)
  const [run,replay]=useState(0)
  const frame=useRef(0),started=useRef(false)
  function stop(){
    started.current=true
    cancelAnimationFrame(frame.current)
    setBeat(12)
  }
  function play(i:number){
    stop()
    select(i)
    replay(r=>r+1)
    if(reduced()){slide(50);return}
    const start=performance.now()
    const ease=(x:number)=>1-(1-Math.min(1,Math.max(0,x)))**3
    // Small screens give each scene the whole stage before the split settles.
    const side=innerWidth<1200?100:74
    function animate(now:number){
      const t=Math.max(0,now-start)
      if(reduced()){stop();slide(50);return}
      const pos=split+(side-split)*ease(t/550)
        +(100-2*side)*ease((t-3400)/750)
        +(side-50)*ease((t-6200)/650)
      slide(Math.round(pos*10)/10)
      setBeat(Math.min(12,Math.floor(t/480)))
      if(t<6900)frame.current=requestAnimationFrame(animate)
    }
    animate(start)
  }
  useEffect(()=>{
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)&&!started.current){observer.disconnect();play(0)}
    },{threshold:.4})
    observer.observe(stage.current!)
    return ()=>{observer.disconnect();cancelAnimationFrame(frame.current)}
  },[])
  function drag(x:number){
    const rect=stage.current!.getBoundingClientRect()
    slide(Math.max(0,Math.min(100,Math.round(100*(x-rect.left)/rect.width))))
  }
  return <section class="lp-block lp-wrap lp-compare">
    <h2>The same day, without it and with it.</h2>
    <div class={'lp-stage'+(scene===2?' lp-late':'')} ref={stage} style={{'--split':split+'%'}}>
      <Layer key={run} scene={scene} beat={beat} auto={false}/>
      <Layer key={-run-1} scene={scene} beat={beat} auto/>
      <div class="lp-divider"><div role="slider" aria-label="Without and with Ducks in a Row" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)} tabIndex={0}
        onPointerDown={e=>{stop();e.currentTarget.setPointerCapture(e.pointerId)}}
        onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))drag(e.clientX)}}
        onKeyDown={e=>{
          const positions:Record<string,number>={ArrowLeft:split-5,ArrowRight:split+5,ArrowUp:split+5,ArrowDown:split-5,Home:0,End:100}
          if(e.key in positions){e.preventDefault();stop();slide(Math.max(0,Math.min(100,positions[e.key])))}
        }}>
        <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true"><path d="M11 5L4 12L11 19M23 5L30 12L23 19" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div></div>
    </div>
    <div class="lp-tabs">{scenes.map((name,i)=><button key={name} aria-pressed={scene===i} onClick={()=>play(i)}><Play/>{name}</button>)}</div>
  </section>
}

function Layer({scene,beat,auto}:{scene:number;beat:number;auto:boolean}){
  const done=beat>=9
  const count=auto?scene+Number(done):Math.min(totals[scene],(totals[scene-1]||0)+beat)
  const sent=auto?(done?4:0):beat-(scene?0:2)
  const prompt=scene?'Submissions close one day later. Tell everyone.':'Write the announcement for tonight.'
  return <div class={'lp-layer '+(auto?'lp-with':'lp-without')}>
    <div class="lp-pane">
      <div class="lp-score"><span>You did <strong key={count}>{count}</strong></span>{auto?'With Ducks in a Row':'Without'}</div>
      {scene===2?<div class="lp-midnight">
        {auto?<Keeper pose="sleep" size={155}/>:<div key={Math.min(beat,5)} class="lp-buzz">03:04</div>}
        {questions.map((q,i)=>i<(auto?beat-6:beat+1)&&<div key={q} class="lp-question"><span>{q}</span>
          {i<4&&i<(auto?beat-7:beat)&&<b>{auto?<><Icon name="check" size={17}/>{replies[i]}</>:<Typed text={replies[i]}/>}</b>}
          {i===4&&auto&&<b>
            <svg width="19" height="19" viewBox="0 0 24 24" aria-label="Morning" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round">
              <path d="M2 17h20M5 21h14M6 17a6 6 0 1 1 12 0M12 3v4M3 7l3 3M21 7l-3 3"/>
            </svg>Waits for you
          </b>}
        </div>)}
      </div>:<div class="lp-posts">
        <div class="lp-command">
          {auto?<><span>{beat<8?<span class="lp-dots" aria-hidden="true"><i/><i/><i/></span>:beat===8?<Typed text={prompt}/>:prompt}</span>
            <b key={String(done)} class={done?'lp-pressed':''}>Do it{beat===9&&<Hand/>}</b></>:
            scene?<span><del>31 Dec</del> <Icon name="arrow"/> 1 Jan</span>:
            <><span><Typed text="Submissions close 31 Dec"/></span>
              {beat>=2&&<b key={Math.min(beat,6)}>{beat===2?<>Copy<Hand/></>:'Paste'}</b>}</>}
        </div>
        <div class="lp-notes">{apps.map((kind,i)=>{
          const updated=i<sent
          return <div class="lp-note" key={kind+updated}>
            <div><Sign kind={kind} plain size={22}/><span>{names[i]}</span>
            {auto&&done&&<svg width="20" height="20" viewBox="0 0 24 24" aria-label="Pinned"><path fill="currentColor" d="M14 1l9 9-3 1-5 5v5l-5-5-8 6 6-8-5-5h5l5-5z"/></svg>}</div>
            {(scene===1||updated)&&<><span>Submissions close</span>
              <strong>{scene&&updated?<>{!auto&&<del>31 Dec</del>}1 Jan</>:'31 Dec'}</strong></>}
            {!auto&&sent===i+1&&<Hand/>}
          </div>
        })}</div>
      </div>}
    </div>
  </div>
}

function Hand(){
  return <svg class="lp-point" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
    <path d="M20 39L6 31Q2 27 7 25L16 27L6 11Q4 6 9 6Q11 6 13 9L20 19Q21 14 26 16Q29 11 34 15Q38 13 41 19L45 29L44 36L26 45Z" fill="white" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/>
    <path d="M20 19L23 23M26 16L29 21M34 15L36 19M22 40L43 31" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  </svg>
}

function Typed({text}:{text:string}){
  const [length,setLength]=useState(reduced()?text.length:0)
  useEffect(()=>{
    if(reduced())return
    let i=0
    const timer=setInterval(()=>{setLength(++i);if(i>=text.length)clearInterval(timer)},Math.floor(420/text.length))
    return ()=>clearInterval(timer)
  },[text])
  return <>{text.slice(0,length)}</>
}
