import { render } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/dm-sans'
import './style.css'
import { Duck, Icon, Parade, Scenery } from './art'
import { getReport, mock, safeUrl, stream, update } from './api'
import type { Check, Input, Question, Report, Source } from './api'
import { Copy, Evidence, Findings, Log, Organiser, Sources, time, Watch } from './report'
import type { Inspect } from './report'

const homePath = '/' + (mock ? '?mock=1' : '')
const reportPath = (id: string) => '/r/' + encodeURIComponent(id) + (mock ? '?mock=1' : '')
const tabs = ['Report', 'I run this page', 'Keep watch', 'Check log']
const examples = [['quackathon', 'Quackathon'], ['agreed', 'Open build weekend'], ['single', 'Campus build night']]
function Home({ run }: { run: (input: Input) => void }) {
  const [url, setUrl] = useState('')
  const [notes, setNotes] = useState<{ label: string; text: string }[]>([])
  const [error, setError] = useState('')
  function submit(e: Event) {
    e.preventDefault()
    const input = url.trim()
    const link = input ? safeUrl(/^[^:/\s]+\.[^:/\s]+/.test(input) ? 'https://' + input : input) : undefined
    if (input && !link) return setError('Use a web link starting with https:// or http://.')
    if (!input && !notes.length) return setError('Enter a link or paste an announcement first.')
    if (notes.some(n => !n.label.trim() || !n.text.trim())) return setError('Give each announcement a label and a message, or remove the empty one.')
    setError('')
    run({ ...link && { url: link }, ...notes.length && { pasted: notes } })
  }
  return <main class={'home' + (notes.length ? ' expanded' : '')}>
    <Scenery/>
    {mock && <div class="sampleNote">Sample mode · <a href="/">Switch to live checks</a></div>}
    <div class="hero">
      <Parade/>
      <h1>Ducks in a Row</h1>
      <p class="intro">Paste a link to see if the sources agree.</p>
      <form onSubmit={submit}>
        <div class="search">
          <Icon name="link" size={27}/>
          <input type="text" inputMode="url" autoCapitalize="off" spellcheck={false} placeholder="Paste a link here" aria-label="Link to check" value={url} onInput={e => setUrl(e.currentTarget.value)}/>
          <button class="primary" type="submit">Check{notes.length ? '' : ' link'} <Icon name="arrow" size={23}/></button>
        </div>
        {error && <p role="alert">{error}</p>}
        {notes.map((note, i) => <fieldset class="note" key={i}>
          <legend>Announcement {i+1}</legend>
          <button type="button" class="icon close" aria-label={'Remove announcement ' + (i+1)} onClick={() => setNotes(notes.filter((_, index) => index !== i))}><Icon name="close"/></button>
          <label>Label<input autoFocus required placeholder="e.g. Discord announcement" value={note.label} onInput={e => { note.label = e.currentTarget.value; setNotes([...notes]) }}/></label>
          <label>Message<textarea required rows={3} placeholder="Paste the full text" value={note.text} onInput={e => { note.text = e.currentTarget.value; setNotes([...notes]) }}/></label>
        </fieldset>)}
        <button type="button" class="add link" onClick={() => setNotes([...notes,{ label: '', text: '' }])}><Icon name="plus" size={18}/>{notes.length ? 'Add another announcement' : 'Paste an announcement'}</button>
        {notes.length > 0 && <button class="primary bottom" type="submit">Check sources <Icon name="arrow"/></button>}
      </form>
      {!notes.length && <div class="examples"><span>Try a sample</span>
        {examples.map(([id, label]) => <a key={id} href={'/r/' + id + '?mock=1'}>{label}</a>)}
      </div>}
    </div>
  </main>
}

function Working({ report, inspect, line }: { report?: Report; inspect: Inspect; line: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const start = Date.now()
    const timer = setInterval(() => setSeconds(Math.floor((Date.now()-start)/1000)),1000)
    return () => clearInterval(timer)
  }, [])
  return <main class="wrap working">
    <h1>{report?.subject.title || 'Checking the link'}</h1>
    <div class="line" role="status">{line}</div>
    <div class="timer"><Icon name="clock" size={17}/>{seconds}s elapsed {report && ' · ' + report.sources.filter(s => ['read','cached'].includes(s.status)).length + ' read'}</div>
    <div class="pool">
      {report?.sources.length ? <Sources working report={report} inspect={inspect}/> : <Parade/>}
      <div class="ripples"/>
    </div>
    {report?.sources.length ? <p>Select a duck to see what’s been read so far.</p> : <p>Looking for public sources. This can take a minute.</p>}
    {seconds >= 65 && <p>This is taking longer than usual. You can start a new check at any time.</p>}
  </main>
}

function App() {
  const [screen, show] = useState<'home' | 'loading' | 'running' | 'done' | 'error'>('home')
  const [raw, setReport] = useState<Report>()
  // Separate excluded pages before they can reach any chart, inspector or edit control.
  const report = useMemo(() => raw && ({
    ...raw, sources: raw.sources.filter(s => s.status !== 'unused')
  }), [raw])
  const unused = raw?.sources.filter(s => s.status === 'unused') ?? []
  const [tab, switchTab] = useState(0)
  const [selected, select] = useState<{ sourceId: string; question?: Question }>()
  const [line, say] = useState('')
  const [failure, fail] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [joined, setJoined] = useState<Record<string,string>>({})
  const current = useRef<AbortController>()
  const retry = useRef<() => void>()
  const inspect: Inspect = (source, question) => select({ sourceId: source.id, question })
  function reset() {
    current.current?.abort()
    current.current = new AbortController()
    setReport(undefined)
    switchTab(0)
    setJoined({})
    select(undefined)
    window.scrollTo(0,0)
    return current.current.signal
  }
  function finish(value: Report, previous?: Report) {
    if (value.status === 'failed') throw new Error(value.error || 'This check could not finish.')
    if (value.status === 'running') throw new Error('This check is still running. Try again in a moment.')
    setReport(value)
    const arrivals: Record<string,string> = {}
    for (const q of value.questions.filter(q => q.state === 'agree')) {
      const old = previous?.questions.find(o => o.id === q.id && o.state === 'disagree')
      if (old) {
        const other = old.rows.find(row => row.display !== q.rows[0]?.display)
        const sourceId = previous?.claims.find(c => other?.claimIds.includes(c.id))?.sourceId
        if (sourceId) arrivals[q.id] = sourceId
      } else if (mock && !previous && value.id === 'joined') {
        const item = value.changes.find(c => c.questionId === q.id)
        if (item) arrivals[q.id] = item.sourceId
      }
    }
    setJoined(arrivals)
    show('done')
    window.scrollTo(0,0)
  }
  function problem(e: unknown) {
    fail(e instanceof TypeError ? 'Couldn’t reach the check service. Check your connection and try again.' :
      e instanceof SyntaxError ? 'The check service sent an unreadable response. Try again.' : (e as Error).message)
    show('error')
    select(undefined)
  }
  async function load() {
    const signal = reset()
    const match = location.pathname.match(/^\/r\/([^/]+)\/?$/)
    if (!match) { show('home'); return }
    retry.current = load
    show('loading')
    try {
      const value = await getReport(decodeURIComponent(match[1]),signal)
      if (!signal.aborted) finish(value)
    } catch (e) { if (!signal.aborted) problem(e) }
  }
  async function run(body: Check, previous = report) {
    const signal = reset()
    retry.current = () => run(body, previous)
    say('Getting the check ready…')
    show('running')
    let value: Report | undefined
    try {
      for await (const event of stream(body,signal)) {
        if (signal.aborted) return
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'say') say(event.text)
        if (event.type === 'start') value = event.report
        if (event.type === 'done') {
          finish(event.report, 'id' in body ? previous : undefined)
          const path = reportPath(event.report.id)
          if (location.pathname + location.search !== path) history.pushState(null,'',path)
          return
        }
        if (value) { value = update(value,event); setReport(value) }
      }
      if (!signal.aborted) throw new Error('The connection closed before the report was ready. Try again.')
    } catch (e) { if (!signal.aborted) problem(e) }
  }
  useEffect(() => {
    load()
    const network = () => setOnline(navigator.onLine)
    window.addEventListener('popstate',load)
    window.addEventListener('online',network)
    window.addEventListener('offline',network)
    return () => {
      current.current?.abort()
      window.removeEventListener('popstate',load)
      window.removeEventListener('online',network)
      window.removeEventListener('offline',network)
    }
  }, [])
  useEffect(() => {
    document.title = (report?.subject.title ? report.subject.title + ' · ' : '') + 'Ducks in a Row'
  }, [report?.subject.title])
  const source = report?.sources.find(s => s.id === selected?.sourceId)
  const read = raw?.sources.filter(s => ['read','cached','unused'].includes(s.status)).length
  const failed = report?.sources.filter(s => s.status === 'failed') || []
  return <>
    {!online && <div class="offline" role="status">You’re offline. Reconnect to check live pages.</div>}
    {screen === 'home' ? <Home run={run}/> : <>
      <header><div class="wrap">
        <a class="brand" href={homePath}><Duck/>Ducks in a Row</a>
        {mock && <span class="sample">Sample</span>}
        <a class="inline new" href="/"><Icon name="plus" size={18}/>New check</a>
      </div></header>
      {screen === 'loading' && <main class="wrap working" role="status"><Parade/><h2>Opening report…</h2></main>}
      {screen === 'running' && <Working {...{ report, line, inspect }}/>}
      {screen === 'error' && <main class="wrap working">
        <Duck kind="slides"/><h1>Couldn’t finish the check</h1><p role="alert">{failure}</p>
        <div class="actions"><button class="primary" onClick={() => retry.current?.()}>Try again <Icon name="retry"/></button>
        <a href={homePath}>Check a different link</a></div>
      </main>}
      {screen === 'done' && report && <main class="wrap report">
        <div class="headline"><div><h1>{report.subject.title}</h1>
          <p>{report.headline}</p></div><Copy label="Copy report link" value={location.origin + reportPath(report.id)}/></div>
        <div class="meta">{read} {read === 1 ? 'source' : 'sources'} read{report.checkedAt && ' · ' + time(report.checkedAt)}</div>
        {failed.length > 0 && <div class="failedList">Couldn’t read {failed.map((s,i) => <span key={s.id}>{i > 0 && ', '}<button class="link" onClick={() => inspect(s)}>{s.title}</button></span>)}</div>}
        <nav aria-label="Report views">{tabs.map((title,i) => <button key={title} aria-current={i === tab ? 'page' : undefined} onClick={() => switchTab(i)}>{title}</button>)}</nav>
        {tab === 0 && <Findings {...{ report, inspect, joined, unused }}/>}
        {tab === 1 && <Organiser {...{ report, run }}/>}
        {tab === 2 && <Watch report={report} save={next => setReport(old => old === raw ? next : old)}/>}
        {tab === 3 && <Log {...{ report, run }}/>}
      </main>}
      {source && report && <Evidence report={report} source={source} question={selected?.question} close={() => select(undefined)}/>}
    </>}
  </>
}
render(<App/>,document.getElementById('app')!)
