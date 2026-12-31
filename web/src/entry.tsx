import {render} from 'preact'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/fredoka'
import {mock, replay} from './api'

const [,route,slug] = location.pathname.split('/')
const id = decodeURIComponent(slug || '')
const params = new URLSearchParams(location.search)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}
if (route === 'share') {
  const last = localStorage.getItem('last-room') || '/'
  const target = new URL(last.startsWith('/desk/')?last:'/', location.origin)
  target.searchParams.set('text',params.get('text') || '')
  location.replace(target.pathname + target.search)
} else if (['r','check','practice'].includes(route) || replay) {
  void import('./main')
} else {
  const root = document.getElementById('app')!
  if (route === 'desk' && id) {
    const key = new URLSearchParams(location.hash.slice(1)).get('key')
    if (key) localStorage.setItem('room-key:'+id, key)
    if (key || params.has('text')) history.replaceState(null,'',location.pathname+(mock?'?mock=1':''))
    import('./desk').then(({Desk}) => render(<Desk id={id} shared={params.get('text') || ''}/>,root))
  } else if (route === 'e' && id) {
    import('./event').then(({PublicEvent}) => render(<PublicEvent id={id}/>,root))
  } else import('./welcome').then(({Welcome}) => render(<Welcome/>,root))
}
