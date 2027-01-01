import {useEffect,useRef,useState} from 'preact/hooks'
import type {Phone,PhonePress} from '../../src/shared/room'
import {CopyText,ErrorLine} from './ui'
import {issue,phone} from './room-api'
import {useRoom} from './context'

const GET_HELPER='git clone https://github.com/RudraO2/ducks-in-a-row && cd ducks-in-a-row/helper && npm install'
const SHOWN=40

/** The crew member's own WhatsApp: the code to scan, their groups, a switch for each. The program on their computer does the work. */
export function WhatsApp(){
  const {r}=useRoom()
  const [p,set]=useState<Phone>(),[error,fail]=useState(''),[refused,refuse]=useState(''),[find,search]=useState(''),[back,since]=useState(0)
  // What was pressed stands at once. The program needs a second or two to do it.
  const [wish,hope]=useState<Record<string,boolean>>({})
  const alive=useRef(true)
  async function ask(press?:PhonePress){
    try{const now=await phone(r.id,press);if(alive.current){set(now);fail('');if(!now.waiting.length&&!press)hope({})}}
    catch(e){if(alive.current){(press?refuse:fail)(issue(e));if(press)hope({})}}
  }
  useEffect(()=>{
    if(r.practice)return
    alive.current=true
    let timer=0
    const loop=async()=>{if(!document.hidden)await ask();if(alive.current)timer=window.setTimeout(loop,1500)}
    void loop()
    return()=>{alive.current=false;clearTimeout(timer)}
  },[r.id])
  if(r.practice)return <p>Practice events have made-up groups. Connect your WhatsApp from your own event.</p>
  if(!p)return error?<ErrorLine text={error}/>:<p role="status">Looking for your WhatsApp…</p>

  const press=(key:string,value:boolean,what:PhonePress)=>{refuse('');hope(w=>({...w,[key]:value}));void ask(what)}
  const groups=(p.groups||[]).filter(g=>g.name.toLowerCase().includes(find.trim().toLowerCase())).sort((a,b)=>Number(b.on)-Number(a.on)||a.name.localeCompare(b.name))
  const on=(p.groups||[]).filter(g=>g.on).length
  const writes=wish['writes']??!p.paused
  return <div class="stack phone">
    {p.state==='away'&&<>
      <p>WhatsApp wants a connection that stays open, so a small program on your computer holds it. You control it from here, on any device.</p>
      <ol class="pairingSteps">
        <li><strong>Get the program once</strong><p>It keeps your login on your computer. You need Node 22.18 or newer.</p><div class="actions"><code>{GET_HELPER}</code><CopyText text={GET_HELPER}/></div></li>
        <li><strong>Start it and leave it open</strong><p>This line is only for you. It opens your desk.</p><div class="actions"><code>{p.start}</code><CopyText text={p.start}/></div></li>
        <li><strong>Scan the code</strong><p role="status">It appears here as soon as the program runs.</p></li>
      </ol>
    </>}
    {p.state==='starting'&&<p role="status">Connecting to WhatsApp…</p>}
    {p.state==='off'&&<p>Another copy of the program took over, so this one stopped. Start it again if you want it here.</p>}
    {p.state==='qr'&&<div class="scan">{p.qr?<img src={p.qr} width="232" height="232" alt="Code to scan with WhatsApp"/>:<p role="status">The code is on its way…</p>}
      <ol><li>Open WhatsApp on your phone.</li><li>Go to Settings, then Linked devices.</li><li>Tap Link a device and scan this.</li><li>Your groups appear here, all switched off.</li></ol></div>}
    {p.state==='on'&&<>
      <label class="switch main"><input type="checkbox" checked={writes} disabled={'writes' in wish} onChange={()=>press('writes',!writes,{do:'pause',paused:writes})}/><span>{writes?'Writes in the groups that are on':'Paused'}<small>{writes?'With Approve, every answer waits for your yes':'Groups that are on are read. Nothing is written in any of them'}</small></span>
        <b class="chip leaf">{p.who?p.who+' is linked':'Linked'}</b></label>
      {!p.groups?<p role="status">Asking your computer for the groups…</p>:<>
        <div class="finder"><input type="search" aria-label="Find a group" placeholder="Find a group" value={find} onInput={e=>search(e.currentTarget.value)}/>
          <label>When I switch one on, read<select value={back} onChange={e=>since(Number(e.currentTarget.value))}><option value={0}>only new messages</option><option value={1}>the last day too</option><option value={2}>the last two days too</option><option value={7}>the last week too</option></select></label></div>
        <small>{on} of {p.groups.length} groups on. Only you see this list, and only while it is open.</small>
        <ul class="groups">{groups.slice(0,SHOWN).map(g=>{
          const lit=wish[g.id]??g.on, auto=wish[g.id+' auto']??g.auto
          return <li key={g.id}><label class="switch"><input type="checkbox" checked={lit} disabled={g.id in wish} onChange={()=>press(g.id,!lit,{do:'group',group:g.id,on:!lit,...(!lit&&back>0&&{back})})}/><span>{g.name}<small>{g.size} {g.size===1?'member':'members'}</small></span></label>
            {g.on&&lit&&<div class="tabs" role="group" aria-label={'Answers in '+g.name}>{([[true,'Auto'],[false,'Approve']] as const).map(([to,name])=><button type="button" key={name} aria-pressed={auto===to} disabled={g.id+' auto' in wish} onClick={()=>auto!==to&&press(g.id+' auto',to,{do:'group',group:g.id,auto:to})}>{name}</button>)}</div>}</li>})}</ul>
        {!groups.length&&<p>No group with that name.</p>}
        {groups.length>SHOWN&&<small>And {groups.length-SHOWN} more. Type a name to find one.</small>}
      </>}
      <div class="actions"><button type="button" class="sub" onClick={()=>void ask({do:'refresh'})}>Refresh the list</button>
        <details class="quiet"><summary>Unlink WhatsApp</summary><button type="button" class="warn" onClick={()=>void ask({do:'unlink'})}>Yes, unlink it. I would have to scan again</button></details></div>
    </>}
    <ErrorLine text={refused||error||p.wrong||''}/>
    {p.state!=='on'&&<small>It speaks with your own number, and it is not an official WhatsApp interface. In each group you choose if proven answers go out by themselves, or if every answer waits for your yes.</small>}
  </div>
}
