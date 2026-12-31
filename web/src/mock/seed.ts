import type {Room,Fact,Message,Channel} from '../../../src/shared/room'
import type {Start} from '../room-api'
export const uid=()=>crypto.randomUUID()
export const now=()=>new Date().toISOString()
export const shift=(iso:string,minutes:number)=>new Date(Date.parse(iso)+minutes*60000).toISOString()
export const stamp=(iso:string)=>new Date(iso).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Kolkata'}).replace(' at',',')+' IST'
export function typed(value:string):Fact['typed'] {
  const time=Date.parse(value.replace(/ IST$/i,' GMT+0530'))
  if(Number.isFinite(time) && /\d{4}/.test(value)) return {kind:'instant',precision:'minute',iso:new Date(time).toISOString()}
  return {kind:'text',text:value}
}
export function makeFact(id:string,topic:string,value:string,label='Organiser'):Fact{
  return {id,topic,value,question:topic+'?',state:value?'set':'open',source:{label},history:[],shown:true,updatedAt:now(),typed:typed(value)}
}
export function seed(id:string,start:Start):Room{
  const at=shift(now(),-65)
  const end=new Date(shift(at,7*1440))
  end.setUTCHours(14,30,0,0)
  const iso=end.toISOString(), date=stamp(iso)
  const channels:Channel[]=(['discord','telegram','whatsapp','page'] as const).map((kind,i)=>({
    id:kind,kind,name:['Discord','Telegram','WhatsApp','Unstop'][i],mode:i===3?'hand':'practice',state:'on',
    url:['https://discord.com','https://telegram.org','https://whatsapp.com','https://unstop.com'][i]
  }))
  const messages:Message[]=['Maya','Isha','Leo','Ravi','Dan'].map((who,i)=>({id:uid(),who,channelId:channels[i%3].id,text:'Can we submit a project we started last week?',at:shift(at,20+i)}))
  const care={id:uid(),who:'Kim',channelId:'telegram',text:'My demo upload keeps failing. Can someone help?',at:shift(at,30)}
  const scam={id:uid(),who:'Guest',channelId:'discord',text:'Pay a fee here to claim your prize [link hidden]',at:shift(at,34)}
  const source='Event site'
  const open=makeFact('team','Team size','',source)
  open.options=[{value:'1 to 4 people',from:'Event site'},{value:'1 to 5 people',from:'Unstop'}]
  return {id,practice:!!start.practice,title:start.title||'Ripple Hack',about:'A weekend to build something useful for your neighbourhood.',link:start.link,createdAt:at,updatedAt:now(),zone:'Asia/Kolkata',
    facts:[makeFact('end','Submit by',date,source),open,makeFact('prize','Prize pool','₹50,000',source),makeFact('venue','Venue','Online','Discord'),makeFact('start','Kickoff',stamp(shift(iso,-2880)),source)],
    channels,posts:channels.map(c=>({id:uid(),at,channelId:c.id,text:'Submit your demo by '+date+'.',kind:'announcement',state:c.mode==='hand'?'by-hand':'sent',mentions:[{factId:'end',quote:date}]})),
    chat:[...messages,care,scam],notes:[{id:uid(),title:'Demo video',text:'Keep your video under three minutes.',at},...(start.pasted||[]).map(n=>({id:uid(),title:n.label,text:n.text,at}))],
    cards:[{id:uid(),kind:'question',state:'open',at:messages[0].at,messages,title:messages[0].text,why:'No fact covers earlier work.'},
      {id:uid(),kind:'care',state:'open',at:care.at,messages:[care],title:care.text,why:'Kim needs help with the form.'},
      {id:uid(),kind:'shield',danger:'scam',at:scam.at,messages:[scam],title:'Possible prize scam',state:'open',why:'This post asks for a payment to claim a prize.'}],
    plans:[],tasks:[{id:uid(),title:'Check the submission form',owner:'Asha',when:{factId:'end',offset:-180},due:shift(iso,-180),done:false}],
    reminders:[{id:uid(),text:'One hour left. {topic} {value}.',factId:'end',offset:-60,due:shift(iso,-60),state:'waiting',channelIds:['discord','telegram']}],
    leads:[{id:uid(),name:'OpenStreetMap',what:'partner',url:'https://www.openstreetmap.org/about',why:'A mapping community for local projects.',quote:'OpenStreetMap is built by a community of mappers',state:'new'}],
    guests:[{id:uid(),name:'Maya Rao',email:'maya@example.org',team:'Otters',at,state:'in'}],crew:[{id:'owner',name:'Organiser',role:'owner'}],
    log:channels.slice(0,3).map(c=>({id:uid(),at,service:c.name,via:'practice',what:'Post the deadline',status:200,ms:120,outcome:'ok'})),
    counts:{alone:0,answered:0,corrected:0,stopped:0},settings:{auto:true,join:true,seats:80}}
}
