importScripts('/shell.js')
const prefix='ducks-shell-'
const version=prefix+self.shell.join('').split('').reduce((n,c)=>Math.imul(n,31)+c.charCodeAt(0)|0,0)
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(version).then(cache=>cache.addAll([
    '/','/duck.svg','/manifest.webmanifest','/captain-192.png','/captain-512.png',...self.shell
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
  }else if(self.shell.includes(url.pathname)||['/duck.svg','/manifest.webmanifest','/captain-192.png','/captain-512.png'].includes(url.pathname)){
    // The same immutable file may be preloaded and later requested as a CORS module.
    event.respondWith(caches.open(version).then(async cache=>(await cache.match(url.pathname,{ignoreVary:true}))||fetch(req)))
  }
})
self.addEventListener('push',event=>{
  let data={}
  try{data=event.data.json()}catch{data.body=event.data?.text()}
  event.waitUntil(self.registration.showNotification(data.title||'Ducks in a Row',{
    body:data.body||data.text||'Open your inbox to see the latest card.',
    icon:'/captain-192.png',data:{url:data.url||data.link||(data.id?'/desk/'+encodeURIComponent(data.id):'/')}
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  const url=new URL(event.notification.data.url,location.origin)
  event.waitUntil(self.clients.openWindow(url.origin===location.origin?url.href:'/'))
})
