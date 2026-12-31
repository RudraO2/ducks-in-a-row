import type {Action,RoomEvent,Room,Card,Fact,Plan,Step,EventPage,Message,Guest} from '../../../src/shared/room'
import type {Start} from '../room-api'
import {uid,now,seed,makeFact,shift,typed} from './seed'
const delay=(ms=320)=>new Promise(resolve=>setTimeout(resolve,ms))
function save(room:Room){
  room.updatedAt=now()
  localStorage.setItem('pond-sample:'+room.id,JSON.stringify(room))
}
export function read(id:string):Room{
  const raw=localStorage.getItem('pond-sample:'+id)
  if(raw) return JSON.parse(raw)
  const room=seed(id,{practice:true})
  save(room)
  return room
}
function propose(r:Room,text:string,f?:Fact,to?:string,places?:string[]):Plan{
  const changes=f&&to?[{factId:f.id,topic:f.topic,from:f.value,to}]:[]
  const steps:Step[]=[]
  for(const c of r.channels.filter(c=>!places||places.includes(c.id))){
    const old=r.posts.filter(p=>p.channelId===c.id&&p.mentions.some(m=>m.factId===f?.id))
    for(const p of old) steps.push({id:uid(),channelId:c.id,postId:p.id,kind:c.mode==='hand'?'hand':'edit',before:p.text,after:p.text.replaceAll(f!.value,to!),state:'ready'})
    if(!old.length||c.mode!=='hand') steps.push({id:uid(),channelId:c.id,kind:c.mode==='hand'?'hand':'post',after:text,state:'ready'})
  }
  const plan:Plan={id:uid(),title:f?f.topic:'Announcement',changes,text,mentions:f?[{factId:f.id,quote:to!}]:r.facts.filter(x=>x.value&&text.includes(x.value)).map(x=>({factId:x.id,quote:x.value})),
    steps,state:'draft',notes:f&&r.reminders.some(m=>m.factId===f.id)?['The reminders tied to this date will move too.']:[],createdAt:now(),by:'Organiser'}
  r.plans.unshift(plan)
  return plan
}
function change(r:Room,f:Fact,value:string){
  f.history.push({at:now(),from:f.value,to:value,by:'Organiser'})
  Object.assign(f,{value,state:'set',typed:typed(value),updatedAt:now(),source:{label:'Organiser'}})
  const iso=f.typed?.kind==='instant'?f.typed.iso:undefined
  for(const t of r.tasks.filter(t=>t.when.factId===f.id&&!t.done)){
    if(t.due) t.moved={from:t.due,at:now()}
    t.due=iso?shift(iso,t.when.offset||0):undefined
  }
  for(const m of r.reminders.filter(m=>m.factId===f.id&&m.state==='waiting')) m.due=iso?shift(iso,m.offset):undefined
}
function deliver(r:Room,p:Plan,s:Step){
  const old=r.posts.find(o=>o.id===s.postId)
  if(old){
    (old.before??=[]).push({at:old.at,text:old.text})
    old.text=s.after
    old.mentions=p.mentions
    r.counts.corrected++
  }else r.posts.push({id:uid(),at:now(),channelId:s.channelId,kind:'announcement',mentions:p.mentions,state:s.kind==='hand'?'by-hand':'sent',text:s.after})
  s.state='done'
  s.note=undefined
}
function reply(r:Room,c:Card,text:string,auto=false){
  Object.assign(c,{answer:text,by:auto?'Ducks':'Organiser',state:'done',doneAt:now()})
  for(const m of c.messages){
    if(m.channelId!=='public'&&m.channelId!=='forward')r.posts.push({id:uid(),channelId:m.channelId,replyTo:m.id,text,at:now(),mentions:(c.basis||[]).filter(b=>b.factId).map(b=>({factId:b.factId!,quote:b.quote})),kind:'answer',state:'sent'})
    r.counts.answered++
    if(auto) r.counts.alone++
  }
}
function receive(r:Room,m:Message){
  const key=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
  const match=r.cards.find(c=>c.state==='open'&&key(c.title)===key(m.text))
  if(match){match.messages.push(m);return match}
  const topic=/submit|deadline|due|close/i.test(m.text)?'end':/prize|win/i.test(m.text)?'prize':/how many|team size/i.test(m.text)?'team':/where|venue/i.test(m.text)?'venue':/start|kickoff/i.test(m.text)?'start':''
  const f=r.facts.find(f=>f.state==='set'&&f.shown&&(topic===f.id||key(m.text).includes(key(f.topic))))
  const note=r.notes.find(n=>key(m.text).includes(key(n.title)))
  const shield=/api.?key|free money|claim.*prize|scam/i.test(m.text),care=/stuck|help|broken|failing/i.test(m.text)
  const basis=shield||care?undefined:note?[{label:note.title,quote:note.text,noteId:note.id}]:f?[{label:f.source.label,quote:f.value,factId:f.id}]:undefined
  const card:Card={id:uid(),title:shield?'Check a suspicious post':m.text,messages:[m],kind:shield?'shield':care?'care':'question',state:'open',at:m.at,
    why:shield?'This may be unsafe. Review it before sharing.':care?'Someone needs a hand.':basis?'Found in the event facts.':'Waiting for an organiser.',basis}
  r.cards.unshift(card)
  if(basis){
    card.answer=note?note.text:f!.topic+': '+f!.value
    if(r.settings.auto||m.channelId==='forward') reply(r,card,card.answer,true)
  }
  return card
}
export async function* act(a:Start|Action,id?:string):AsyncGenerator<RoomEvent>{
  if(!('do' in a)){
    const room=seed('demo-'+uid().slice(0,8),a)
    yield {type:'say',text:'Opening a sample event…'}
    for(const fact of room.facts){await delay(175);yield {type:'fact',fact}}
    save(room)
    yield {type:'done',room,key:uid()}
    return
  }
  const room=read(id!),r=room
  let planId:string|undefined,cardId:string|undefined,link:string|undefined
  const p='planId' in a?r.plans.find(p=>p.id===a.planId)!:undefined
  const card='cardId' in a?r.cards.find(c=>c.id===a.cardId)!:undefined
  await delay(200)
  switch(a.do){
    case 'set-fact':{
      const f=r.facts.find(f=>f.id===a.factId)
      if(!f) r.facts.push({...makeFact(uid(),a.topic!,a.value),shown:a.shown??true,question:a.question||a.topic+'?'})
      else {
        if(a.shown!=null) f.shown=a.shown
        if(f.value!==a.value&&r.posts.some(p=>p.mentions.some(m=>m.factId===f.id)))
          planId=propose(r,f.topic+': '+a.value+'. Please use this time for your submission.',f,a.value).id
        else if(f.value!==a.value) change(r,f,a.value)
      }
      break
    }
    case 'remove-fact':r.facts=r.facts.filter(f=>f.id!==a.factId);break
    case 'announce':planId=propose(r,'A note from '+r.title+'\n'+a.brief,undefined,undefined,a.channelIds).id;break
    case 'edit-plan':
      if(a.text!==undefined)p!.text=a.text
      for(const s of p!.steps){
        if(s.kind==='post'||!s.before)s.after=p!.text
        if(a.skip)s.state=a.skip.includes(s.id)?'skipped':'ready'
      }
      break
    case 'approve-plan':case 'retry-plan':{
      const retry=a.do==='retry-plan'
      if(!retry) for(const c of p!.changes)change(r,r.facts.find(f=>f.id===c.factId)!,c.to)
      p!.state='running'
      for(const s of p!.steps.filter(s=>s.kind!=='hand'&&s.state===(retry?'failed':'ready'))){
        const c=r.channels.find(c=>c.id===s.channelId)!
        s.state='running'
        yield {type:'step',planId:p!.id,step:{...s}}
        await delay(560)
        const fail=c.kind==='telegram'&&s.kind==='post'&&!r.log.some(l=>l.outcome==='failed')
        if(fail){s.state='failed';s.note='Telegram was busy. Try again.';c.state='broken'}
        else {deliver(r,p!,s);c.state='on'}
        r.log.unshift({id:uid(),at:now(),via:'practice',what:s.kind,service:c.name,status:fail?503:200,ms:560,outcome:fail?'failed':retry?'retried':'ok',note:s.note})
        save(r)
        yield {type:'step',planId:p!.id,step:{...s}}
      }
      p!.state=p!.steps.some(s=>s.state==='failed'||s.state==='ready')?'partly':'done'
      break
    }
    case 'tell':{
      const order={id:uid(),text:a.text,by:'Organiser',at:now(),state:'done' as const,parts:[],reply:'Sample mode has no model to understand this. The practice event on the front page does.'}
      ;(r.orders??=[]).push(order);save(r)
      yield {type:'done',room,orderId:order.id};return
    }
    case 'accept':reply(r,card!,card!.offer!.text);break
    case 'reply':{const m=r.chat?.find(m=>m.id===a.messageId);if(m)r.posts.push({id:uid(),channelId:m.channelId,replyTo:m.id,text:a.text,at:now(),mentions:[],kind:'answer',state:'sent'});break}
    case 'ours':r.ours=[...(r.ours||[]).filter(p=>p.from!==a.from),...(a.yes?[{from:a.from,who:a.who}]:[])];break
    case 'step-done':deliver(r,p!,p!.steps.find(s=>s.id===a.stepId)!);if(p!.steps.every(s=>['done','skipped'].includes(s.state)))p!.state='done';break
    case 'drop-plan':p!.state='dropped';break
    case 'say':case 'ask-for':{
      const m={id:uid(),channelId:a.do==='say'?a.channelId:'forward',text:a.text,who:a.do==='say'?a.who:'Forwarded',at:now()}
      if(a.do==='say'){(r.chat??=[]).push(m);save(r);await delay(550)}
      const c=receive(r,m);cardId=c.id;yield {type:'card',card:c};break
    }
    case 'answer':card!.basis=[];reply(r,card!,a.text);if(a.keep)r.notes.unshift({id:uid(),at:now(),title:card!.title,text:a.text});break
    case 'card':card!.state=a.to;card!.by='Organiser';break
    case 'remove-message':r.chat=r.chat?.filter(m=>!card!.messages.some(x=>x.id===m.id));card!.state='done';r.counts.stopped++;break
    case 'add-note':r.notes.unshift({id:uid(),title:a.title,text:a.text,at:now()});break
    case 'remove-note':r.notes=r.notes.filter(n=>n.id!==a.noteId);break
    case 'connect':r.channels.push({id:uid(),kind:a.kind,name:a.name||a.kind,mode:['page','whatsapp'].includes(a.kind)?'hand':'practice',url:a.address,state:['page','whatsapp'].includes(a.kind)?'on':'pairing',code:'POND-421'});break
    case 'check-channel':Object.assign(r.channels.find(c=>c.id===a.channelId)!,{state:'on',code:undefined});break
    case 'remove-channel':r.channels=r.channels.filter(c=>c.id!==a.channelId);break
    case 'check-pages':{
      const f=r.facts.find(f=>f.id==='team')
      if(f&&f.value!=='1 to 5 people'&&!r.cards.some(c=>c.kind==='page'&&c.state==='open'))r.cards.unshift({id:uid(),state:'open',kind:'page',at:now(),title:'Unstop still says 1 to 5 people',why:'Check the team size.',messages:[],fix:{channelId:'page',factId:f.id,page:'Unstop',url:'https://unstop.com',from:'1 to 5 people',to:f.value||'1 to 4 people'}})
      r.check={at:now(),id:'quackathon',headline:'Sample page check',differ:r.cards.filter(c=>c.kind==='page'&&c.state==='open').length};break
    }
    case 'sync':yield {type:'say',text:'Reading practice posts…'};await delay();break
    case 'suggest-tasks':case 'add-task':{
      const when=a.do==='add-task'?a.when:{factId:'end',offset:-30}
      const date=r.facts.find(f=>f.id===when.factId)?.typed
      r.tasks.push({id:uid(),when,title:a.do==='add-task'?a.title:'Brief the judges',owner:a.do==='add-task'?a.owner:undefined,done:false,due:date?.kind==='instant'?shift(date.iso,when.offset||0):when.at});break
    }
    case 'task':if(a.remove)r.tasks=r.tasks.filter(t=>t.id!==a.taskId);else Object.assign(r.tasks.find(t=>t.id===a.taskId)!,{done:a.done});break
    case 'add-reminder':{
      const date=r.facts.find(f=>f.id===a.factId)?.typed
      r.reminders.push({id:uid(),factId:a.factId,offset:a.offset,channelIds:a.channelIds,state:'waiting',text:a.text||'{topic} {value}',due:date?.kind==='instant'?shift(date.iso,a.offset):undefined});break
    }
    case 'remove-reminder':r.reminders=r.reminders.filter(m=>m.id!==a.reminderId);break
    case 'find-leads':r.leads.unshift({id:uid(),name:'Mozilla',what:a.what,url:'https://www.mozilla.org/en-US/mission/',quote:'Our mission is to ensure the Internet is a global public resource',why:'Sample match for '+a.brief,state:'new'});break
    case 'draft-mail':{
      const l=r.leads.find(l=>l.id===a.leadId)!
      l.mail={subject:r.title+' partnership',text:'Hello '+l.name+' team,\n\nWe’re running '+r.title+'. '+r.about+' Would you be interested in joining us as a '+l.what+'?'};l.state='drafted';break
    }
    case 'lead':if(a.remove)r.leads=r.leads.filter(l=>l.id!==a.leadId);else if(a.state)r.leads.find(l=>l.id===a.leadId)!.state=a.state;break
    case 'guest':r.guests.find(g=>g.id===a.guestId)!.state=a.state;break
    case 'settings':{
      const {title,about,do:_,seats,...prefs}=a
      Object.assign(r.settings,prefs)
      if(seats!==undefined)r.settings.seats=seats??undefined
      if(title)r.title=title
      if(about!==undefined)r.about=about
      break
    }
    case 'add-crew':r.crew.push({id:uid(),name:a.name,role:'crew'});link=location.origin+'/desk/'+id+'?mock=1#key='+uid();break
  }
  save(r)
  yield {type:'done',room,planId,cardId,link}
}
export function page(id:string):EventPage{
  const r=read(id)
  const {title,about,link,practice,zone,updatedAt}=r
  const shown=r.facts.filter(f=>f.shown)
  return {id,title,about,link,practice,zone,updatedAt,
    facts:shown.map(({id,topic,question,value,typed,state,updatedAt})=>({id,topic,question,value,typed,state,updatedAt})),
    changes:shown.flatMap(f=>f.history.map(({at,from,to})=>({at,from,to,topic:f.topic}))).sort((a,b)=>b.at.localeCompare(a.at)),
    votes:[],answers:r.cards.filter(c=>c.kind==='question'&&c.state==='done'&&c.answer&&c.by!=='Ducks'&&c.messages.every(m=>m.channelId!=='forward')).map(c=>({title:c.title,text:c.answer!})),
    channels:r.channels.filter(c=>c.url).map(c=>({name:c.name,kind:c.kind,url:c.url!})),
    join:{open:r.settings.join,seats:r.settings.seats,taken:r.guests.filter(g=>g.state==='in').length}}
}
export async function ask(id:string,text:string){
  await delay()
  const r=read(id),c=receive(r,{id:uid(),at:now(),who:'Visitor',channelId:'public',text})
  save(r)
  return c.state==='done'?{answer:c.answer,basis:c.basis,waiting:false}:{waiting:true}
}
export async function join(id:string,data:Pick<Guest,'name'|'email'|'team'>){
  await delay()
  const r=read(id),info=page(id).join
  const state:'waiting'|'in'=info.seats!=null&&info.taken>=info.seats?'waiting':'in'
  if(!info.open)throw new Error('Registration has closed. Refresh the page.')
  r.guests.push({id:uid(),at:now(),...data,state})
  save(r)
  return {state}
}
