importScripts('/shell.js')
const still=['/mark.svg','/manifest.webmanifest','/icon-192.png','/icon-512.png','/keeper/main.webp','/keeper/think.webp','/keeper/sleep.webp','/keeper/bridge.webp']
const prefix='ducks-shell-'
const version=prefix+self.shell.join('').split('').reduce((n,c)=>Math.imul(n,31)+c.charCodeAt(0)|0,0)
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(version).then(cache=>cache.addAll([
    '/',...still,...self.shell
  ])))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url)
  if(req.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api'))return
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).catch(()=>caches.open(version).then(cache=>cache.match('/'))))
  }else if(self.shell.includes(url.pathname)||still.includes(url.pathname)){
    // The same immutable file may be preloaded and later requested as a CORS module.
    event.respondWith(caches.open(version).then(async cache=>(await cache.match(url.pathname,{ignoreVary:true}))||fetch(req)))
  }
})
self.addEventListener('push',event=>{
  let data={}
  try{data=event.data.json()}catch{data.body=event.data?.text()}
  const url=data.url||data.link||(data.id?'/desk/'+encodeURIComponent(data.id):'/')
  event.waitUntil(self.registration.showNotification(data.title||'Ducks in a Row',{
    body:data.body||data.text||'Open your inbox to see the latest card.',
    icon:'/icon-192.png',badge:'/icon-192.png',data:{url,send:data.send},
    // One tap sends the suggested answer that the notification shows.
    ...(data.send&&{actions:[{action:'send',title:'Send it'},{action:'open',title:'Open'}],requireInteraction:true})
  }))
})
async function sendIt(send,url){
  let text='Sent.'
  try{
    const res=await fetch('/api/push/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(send)})
    if(!res.ok)text=(await res.json().catch(()=>null))?.error||'It was not sent. Open the card and try again.'
  }catch{text='No connection. Nothing was sent.'}
  await self.registration.showNotification('Ducks in a Row',{body:text,icon:'/icon-192.png',badge:'/icon-192.png',data:{url}})
}
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  const {url:target,send}=event.notification.data
  if(event.action==='send'&&send)return event.waitUntil(sendIt(send,target))
  const url=new URL(target,location.origin)
  event.waitUntil(self.clients.openWindow(url.origin===location.origin?url.href:'/'))
})
