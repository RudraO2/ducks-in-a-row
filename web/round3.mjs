// Run with Vite on localhost. Reject every request outside the two local test servers.
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {mkdir,readFile} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const vite = 'http://localhost:5173'
const dir = 'shots/round3'
await mkdir(dir,{recursive:true})
const main = (await readFile('dist/index.html','utf8')).match(/src="\/(assets\/.*?\.js)"/)[1]
const bytes = gzipSync(await readFile('dist/'+main)).length
console.log('Main gzip',bytes,'bytes')
assert(bytes < 25000)
const recording = (await readFile('src/mock/run.ndjson','utf8')).trim().split('\n')
const report = JSON.parse(recording.at(-1)).e.report
report.id = 'saved'
report.sources[0].status = 'cached'
report.sources[0].reason = 'The page did not respond this time.'
report.notes = ['The search did not finish. We compared the pages you gave.']
report.notes.push(report.notes[0])
report.questions[0].topic = 'Required demonstration materials for returning teams'
report.questions[0].rows[0].display = 'A public project repository, a working demo and a short recording of the build process.'
report.questions[0].rows[1].display = 'A working submission, with detailed notes about how you built and tested it.'
const requests = []
let mode = 'ok'
const server = createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost')
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw && JSON.parse(raw)
  requests.push({path:url.pathname,body,key:req.headers['x-report-key']})
  const send = data => res.end(JSON.stringify(data))
  const id = url.searchParams.get('id')
  if (url.pathname === '/api/report') {
    if (id === 'missing') {res.statusCode=404;return send({error:'Missing'})}
    return send({...report,id})
  }
  if (url.pathname === '/api/watch') return send({report:{...report,id:'watched',watch:body.every==='off'?undefined:{every:body.every,nextAt:report.checkedAt}},key:'watch-key'})
  if (['/api/check','/api/recheck'].includes(url.pathname)) {
    if (mode === 'limited') {res.statusCode=429;return send({error:'Check limit reached.'})}
    const id = mode === 'drop' ? 'recovered' : body.id ? 'rechecked' : 'saved'
    res.setHeader('content-type','application/x-ndjson')
    res.write(JSON.stringify({type:'start',report:{...report,id,status:'running',checkedAt:undefined}})+'\n')
    if (mode === 'drop') return setTimeout(()=>res.end('{"type":"sou'),100)
    return send({type:'done',report:{...report,id},key:'check-key'})
  }
  res.statusCode=400
  send({error:'Unexpected request'})
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const api = 'http://127.0.0.1:'+server.address().port
const browser = await chromium.launch({headless:true})
const errors = []
async function page(width) {
  const p = await browser.newPage({viewport:{width,height:width===1280?900:844},timezoneId:'Asia/Kolkata',reducedMotion:width===320?'reduce':'no-preference'})
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{
    if (m.type()!=='error') return
    if (/Failed to load resource.*(404|429|ERR_INTERNET_DISCONNECTED)/.test(m.text())) console.log('Expected browser network diagnostic:',m.text())
    else errors.push(m.text())
  })
  await p.route('**/*',async route=>{
    const url = new URL(route.request().url())
    if (url.origin!==vite) {errors.push('Unexpected origin '+url.origin); return route.abort()}
    if (url.pathname.startsWith('/api/')) {
      if (mode==='offline') return route.abort('internetdisconnected')
      const res = await route.fetch({url:api+url.pathname+url.search})
      return route.fulfill({response:res})
    }
    return route.continue()
  })
  return p
}
async function open(p,path,selector) {
  await p.goto(vite+path)
  await p.locator(selector).first().waitFor()
  await p.evaluate(()=>document.fonts.ready)
}
async function shot(p,name,fullPage=false) {
  const {width} = p.viewportSize()
  const actual = await p.evaluate(()=>document.documentElement.scrollWidth)
  assert.equal(actual,width,width+' '+name+' scroll width '+actual)
  if (width!==320) await p.screenshot({path:dir+'/'+width+'-'+name+'.png',fullPage,animations:'disabled'})
}
async function keyboard(p,selector) {
  const target=p.locator(selector).first()
  await target.waitFor()
  for(let count=0;count<60;count++) {
    if(await target.evaluate(el=>el===document.activeElement)) {
      await p.keyboard.press('Enter')
      return
    }
    await p.keyboard.press('Tab')
  }
  throw Error('Cannot reach '+selector)
}
async function pond(width) {
  const p=await page(width)
  await open(p,'/?mock=1','.examples')
  await shot(p,'home')
  await p.locator('.add').click()
  await p.waitForSelector('textarea:focus')
  assert(await p.getByLabel('The organiser').isChecked())
  await shot(p,'paste',true)
  await p.locator('.note .close').click()
  await keyboard(p,'.examples button')
  await p.waitForSelector('.summaryLine')
  assert.equal(await p.locator('.summaryLine').count(),2)
  await shot(p,'practice',true)
  await p.locator('.headline .primary').click()
  await p.waitForSelector('.summaryLine')
  assert.equal(await p.locator('.summaryLine').count(),2)
  await keyboard(p,'.practice button')
  await p.waitForSelector('.edit ins')
  await shot(p,'edits')
  for (const [i,field] of ['Entries close','Team size'].entries()) {
    const replacement = await p.locator('.edit ins').textContent()
    await keyboard(p,'.practice .primary')
    const frame = p.frameLocator('iframe')
    const choice = frame.getByLabel(field)
    await choice.waitFor()
    assert.equal(await choice.inputValue(),'1')
    assert.equal(await choice.locator('option').first().textContent(),replacement)
    await shot(p,'page-'+i)
    await p.keyboard.press('Tab')
    if (i) await p.keyboard.press('Tab')
    assert(await choice.evaluate(el=>el===document.activeElement),'Tab into editor')
    await p.keyboard.press('ArrowUp')
    await frame.getByText(/Change saved/).waitFor()
    if (i===0) await p.keyboard.press('Escape')
    else {
      await p.keyboard.press('Tab')
      await p.keyboard.press('Tab')
      assert(await p.getByText('Back to report').evaluate(el=>el===document.activeElement),'Tab back to report')
      await p.keyboard.press('Enter')
    }
    await p.locator('dialog').waitFor({state:'hidden'})
  }
  await keyboard(p,'.practice .primary')
  await p.getByRole('heading',{name:'All in a row',exact:true}).waitFor()
  assert.equal(await p.locator('.summaryLine').count(),0)
  assert.equal(await p.locator('.reunion p').count(),2)
  await shot(p,'joined')
  await p.reload()
  await p.waitForSelector('.still')
  await open(p,'/r/quackathon?mock=1','.summaryLine')
  await p.locator('nav button').last().click()
  assert.match(await p.locator('.log').innerText(),/Tried reading the page directly and it worked/)
  assert.match(await p.locator('.log').innerText(),/Tried again and it worked/)
  await shot(p,'log',true)
  await open(p,'/r/saved','.summaryLine')
  assert.equal(await p.locator('.reportNote').count(),1)
  const counts=await p.locator('.summaryLine').evaluateAll(rows=>rows.map(row=>{
    const [a,b]=[...row.querySelectorAll('.topic,strong')].map(el=>el.getBoundingClientRect())
    return a.bottom>b.top ? 1 : 2
  }))
  console.log(width,'summary text lines',counts)
  assert(counts.every(n=>n===(width===1280?1:2)))
  const heights=await p.locator('.summaryLine').evaluateAll(rows=>rows.map(r=>r.offsetHeight))
  assert(Math.max(...heights)<=(width===1280?70:145),heights.join(','))
  assert(await p.locator('.drifted').first().evaluate(el=>getComputedStyle(el).transform.startsWith('matrix(-1')))
  await shot(p,'long')
  await p.locator('.lane.long').first().scrollIntoViewIfNeeded()
  await shot(p,'lanes')
  await p.getByText(/Sources checked/).click()
  assert.match(await p.locator('.bird.cached').innerText(),/Older copy/)
  assert.match(await p.locator('.bird.cached').innerText(),/did not respond/)
  await p.locator('.bird.cached').click()
  await p.waitForSelector('dialog[open]')
  assert.match(await p.locator('dialog').innerText(),/Older copy/)
  assert.match(await p.locator('dialog').innerText(),/did not respond/)
  await p.keyboard.press('Shift+Tab')
  assert(await p.evaluate(()=>document.activeElement.closest('dialog')!==null))
  await p.keyboard.press('Tab')
  assert(await p.locator('dialog .close').evaluate(el=>document.activeElement===el))
  await shot(p,'evidence')
  await p.keyboard.press('Escape')
  await p.waitForSelector('dialog',{state:'hidden'})
  assert(await p.locator('.bird.cached').evaluate(el=>el===document.activeElement))
  if (width===320) assert.equal(await p.locator('.duck').first().evaluate(el=>getComputedStyle(el).animationName),'none')
  await p.close()
  console.log(width,'practice, log, notes, long text, evidence and focus passed')
}
async function replay(width) {
  const p=await page(width)
  await open(p,'/?replay=1','.working')
  await p.waitForSelector('.activity>div>div:nth-child(3)')
  await p.getByText(/Tavily/).first().waitFor()
  assert.equal(await p.locator('.activity>div>div').count(),3)
  await shot(p,'running')
  await p.waitForSelector('.summaryLine',{timeout:20000})
  assert(await p.locator('.summaryLine .topic').evaluateAll(items=>items.every(el=>el.scrollWidth<=el.clientWidth)))
  await shot(p,'recorded')
  await p.close()
  console.log(width,'recorded replay passed')
}
async function apiCases(){
  const p=await page(390)
  await open(p,'/r/public-sample','.summaryLine')
  await p.getByText('Keep watch').click()
  await p.getByLabel('Daily').check()
  await p.getByText(/Next check around/).waitFor()
  assert.equal(requests.at(-1).key,undefined)
  assert.deepEqual(requests.at(-1).body,{id:'public-sample',every:'day'})
  assert(p.url().endsWith('/r/watched'))
  await p.getByLabel('Off',{exact:true}).check()
  await p.getByText(/Next check around/).waitFor({state:'hidden'})
  assert.equal(requests.at(-1).key,'watch-key')
  assert.deepEqual(requests.at(-1).body,{id:'watched',every:'off'})
  await open(p,'/','.add')
  await p.locator('.add').click()
  await p.locator('textarea').fill('Entries close Sunday')
  await p.getByLabel('Someone else').check()
  await p.locator('.bottom').click()
  await p.waitForSelector('.summaryLine')
  assert.deepEqual(requests.at(-1).body.pasted,[{text:'Entries close Sunday',label:'Announcement 1',from:'someone'}])
  assert.equal(await p.evaluate(()=>localStorage.getItem('duck-key:saved')),'check-key')
  await p.getByText('Keep watch').click()
  await p.getByLabel('Hourly').check()
  await p.getByText(/Next check around/).waitFor()
  assert.equal(requests.at(-1).key,'check-key')
  assert(p.url().endsWith('/r/watched'))
  await p.reload()
  await p.waitForSelector('.summaryLine')
  assert(p.url().endsWith('/r/watched'))
  await p.locator('.headline .primary').click()
  await p.waitForURL('**/r/rechecked')
  assert.equal(requests.at(-1).key,'watch-key')
  await p.getByText('Check log').click()
  await p.getByText('Unplug Firecrawl').click()
  await p.waitForURL('**/r/saved')
  assert.deepEqual(requests.at(-1).body,{from:'rechecked',unplug:['firecrawl']})
  assert.equal(requests.at(-1).key,undefined)
  mode='drop'
  await p.locator('.headline .primary').click()
  await p.getByText(/connection dropped/).waitFor()
  await p.waitForURL('**/r/recovered')
  assert.equal(requests.at(-1).path,'/api/report')
  mode='limited'
  await p.locator('.headline .primary').click()
  await p.waitForSelector('.keyField')
  await shot(p,'limit')
  await open(p,'/r/missing','[role=alert]')
  assert.match(await p.locator('[role=alert]').innerText(),/no report/)
  await p.context().setOffline(true)
  await p.waitForSelector('.offline')
  mode='offline'
  await p.getByText('Try again').click()
  await p.getByText(/Couldn’t reach the check service/).waitFor()
  await shot(p,'offline')
  mode='ok'
  await p.context().setOffline(false)
  await p.waitForSelector('.offline',{state:'hidden'})
  await p.close()
  console.log('Paste, public sample copy, day/off/hour watch, key rotation, refresh, recheck, unplug, interrupted stream recovery, 429, unknown ID and offline retry passed')
}
try {
  await apiCases()
  mode='ok'
  if (!process.argv.includes('--api')) {
    await Promise.all([pond(1280),pond(390),pond(320)])
    await Promise.all([replay(1280),replay(390)])
  }
  assert.deepEqual(errors,[])
  console.log('No unexpected console errors or page errors')
} finally {
  await browser.close()
  server.close()
  if (errors.length) console.error(errors)
}
