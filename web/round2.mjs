import { chromium } from 'playwright-core'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const base = 'http://localhost:8787'
const dir = 'shots/round2'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({headless:true})
const errors = []
const report = await (await fetch(base + '/api/report?id=quackathon')).json()
const main = (await readFile('dist/index.html','utf8')).match(/src="\/(assets\/.*?\.js)"/)[1]
const bytes = gzipSync(await readFile('dist/' + main)).length
console.log('Main gzip',bytes,'bytes')
assert(bytes < 80000)
const edits = new Map()
async function pageFor(width) {
  const page = await browser.newPage({viewport:{width,height:width===390?844:900},timezoneId:'Asia/Kolkata',
    reducedMotion:width===768?'reduce':'no-preference',permissions:['clipboard-read','clipboard-write']})
  page.setDefaultTimeout(8000)
  page.on('pageerror',e=>errors.push([width,e.message]))
  page.on('console',m=>{ if(m.type()==='error')errors.push([width,m.text()]) })
  await page.route('**/api/**',async route=>{
    const path = new URL(route.request().url()).pathname
    if (path==='/api/report' && route.request().method()==='GET') return route.continue()
    if (path==='/api/fix') {
      const key = route.request().postData()
      if (!edits.has(key)) {
        const file = dir + '/owner-response.json'
        const saved = await readFile(file,'utf8').then(JSON.parse).catch(()=>null)
        if (saved?.key === key && saved?.checkedAt === report.checkedAt) edits.set(key,saved.value)
        else {
          const value = await (await route.fetch({timeout:80000})).json()
          await writeFile(file, JSON.stringify({key,checkedAt:report.checkedAt,value}))
          edits.set(key,value)
        }
      }
      return route.fulfill({json:edits.get(key)})
    }
    errors.push(['Blocked network request',path])
    return route.abort()
  })
  return page
}
const open = async (p,path,selector) => {
  await p.goto(base+path)
  await p.locator(selector).first().waitFor()
  await p.evaluate(()=>document.fonts.ready)
}
async function shot(p,name,fullPage=false) {
  const width=p.viewportSize().width
  const size=await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight])
  if(size[0]>width) errors.push([width,name,'overflow',size[0]])
  if (name==='report-full') {
    console.log(width,'report height',size[1])
    if(width>=1280)assert(size[1]<4500)
  }
  if(width===390 || width===1280) await p.screenshot({path:dir+'/'+width+'-'+name+'.png',fullPage})
}

// Simulate the whole exchange in memory. No check or recheck reaches the network.
async function practice(page) {
  const fixture = await page.evaluate(async () => {
    const data = await (await fetch('/api/report?id=quackathon')).json()
    return data
  })
  fixture.id = 'practice'
  fixture.subject.title = 'Paper Boat Weekend'
  fixture.sources = fixture.sources.filter(s=>['s1','l1','s5'].includes(s.id))
  const names=['Event page','Welcome slides','Sign-up page']
  fixture.sources.forEach((s,i)=>{
    s.title=names[i]
    s.url=locationFor(i)
  })
  function locationFor(i){return base+'/practice/abcd123456/'+['event','slides','signup'][i]}
  const q=fixture.questions.find(q=>q.label.includes('How long is the build'))
  q.label='How long is the build?'
  q.pick=1
  q.reasons=['The event page and sign-up page both say 24 hours.']
  q.ask='Can you confirm the build time?'
  fixture.questions=[q]
  fixture.claims=fixture.claims.filter(c=>fixture.sources.some(s=>s.id===c.sourceId) && q.rows.some(r=>r.claimIds.includes(c.id)))
  fixture.input={url:locationFor(0)}
  fixture.changes=[]
  await page.addInitScript(({fixture})=>{
    const real=window.fetch
    window.fetch=async (url,opts)=>{
      if(!['/api/check','/api/recheck'].includes(url))return real(url,opts)
      const input=JSON.parse(opts.body)
      window.lastCheck={input,key:opts.headers['x-produck-key']}
      if(!window.lastCheck.key)return Response.json({error:'The shared key has reached its limit. Try again later or use your own key.'},{status:429})
      if(input.id){
        const q=fixture.questions[0]
        q.state='agree'
        q.rows[1].claimIds.push(...q.rows[0].claimIds)
        q.rows=q.rows.slice(1)
        q.pick=0
        fixture.changes=[{questionId:q.id,sourceId:'l1',from:'48 hours',to:'24 hours'}]
      }
      return new Response(JSON.stringify({type:'done',report:fixture})+'\n')
    }
  },{fixture})
  await open(page,'/','.home')
  await page.getByText('Try the whole loop',{exact:false}).click()
  await page.locator('.keyField input').waitFor()
  assert.match(await page.evaluate(()=>window.lastCheck.input.url),/\/practice\/[a-z0-9]{10}\/event$/)
  await shot(page,'429')
  await page.locator('.keyField input').fill('test-session-only')
  await page.getByText('Try again',{exact:true}).click()
  await page.locator('.practice').waitFor()
  assert.equal(await page.evaluate(()=>window.lastCheck.key),'test-session-only')
  assert.equal(await page.locator('.practice a').first().getAttribute('target'),'_blank')
  if(page.viewportSize().width===390)await page.locator('.practice').scrollIntoViewIfNeeded()
  await shot(page,'practice')
  await page.locator('.practice button').click()
  await page.locator('.arrival').first().waitFor()
  assert.equal(await page.evaluate(()=>window.lastCheck.key),'test-session-only')
  await page.waitForTimeout(680)
  await shot(page,'joining')
  await page.waitForTimeout(3250)
  await shot(page,'joined')
}

async function test(width) {
  const p=await pageFor(width)
  await open(p,'/','.home')
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(x=>x.name.includes('assets/run-')).length),0)
  await shot(p,'home')
  await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight))
  await shot(p,'home-scrolled')
  await p.locator('.add').click()
  await p.locator('.note textarea').fill('Submit on Friday')
  await shot(p,'announcement')
  await open(p,'/r/quackathon','.summaryLine')
  await shot(p,'report-top')
  await shot(p,'report-full',true)
  if (width === 390) {
    const violations=await p.evaluate(()=>Array.from(document.querySelectorAll('main *, header *')).flatMap(el=>{
      if (!el.getClientRects().length || el.closest('svg'))return []
      const box=el.getBoundingClientRect()
      if(el.matches('a,button,summary,select') && (box.width<43.9 || box.height<43.9))return [el.outerHTML.slice(0,100)]
      if(Array.from(el.childNodes).some(c=>c.nodeType===3 && c.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize)<16)return [el.outerHTML.slice(0,100)]
      return []
    }))
    assert.deepEqual(violations,[])
  }
  assert.equal(await p.locator('.summaryLine').count(),report.questions.filter(q=>q.state==='disagree').length)
  assert.equal(await p.locator('.agreements .answer').count(),report.questions.filter(q=>q.state==='agree').length)
  assert.equal(await p.locator('.fold').first().evaluate(el=>el.open),false)
  await p.locator('.summaryLine').first().focus()
  await p.keyboard.press('Enter')
  await p.locator('.pond:target').waitFor()
  await p.keyboard.press('Tab')
  assert(await p.locator('.pond:target .queue button:focus-visible').count())
  await p.keyboard.press('Enter')
  await p.locator('dialog').waitFor()
  await shot(p,'evidence')
  await p.keyboard.press('Escape')
  await p.locator('dialog').waitFor({state:'hidden'})
  assert(await p.locator('.pond:target .queue button:focus').count())
  await p.locator('.pond:target .ask summary').click()
  await p.locator('.pond:target .ask button').click()
  assert((await p.evaluate(()=>navigator.clipboard.readText())).length>10)
  await p.locator('.agreements .answerMain>button').first().click()
  await p.locator('.wordings').waitFor()
  const tab=async i=>{
    await p.locator('nav button').nth(i).click()
    await p.evaluate(()=>window.scrollTo(0,0))
  }
  await tab(1)
  await p.locator('.edit').first().waitFor({timeout:85000})
  assert.equal(await p.locator('.choices select').first().inputValue(),'0')
  assert.equal(await p.locator('.choices select').last().inputValue(),'')
  await shot(p,'owner',true)
  await p.locator('.pagePicker button').last().click()
  await p.locator('.edit button').first().click()
  assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),await p.locator('.edit ins').first().textContent())
  await shot(p,'owner-page',true)
  await tab(2)
  await shot(p,'watch',true)
  await tab(3)
  await shot(p,'log',true)
  for (const id of ['single','agreed','quackathon']) {
    await open(p,'/r/'+id+'?mock=1','.overview')
    if(id==='single')assert.equal(await p.locator('.overview .flock .duck').count(),1)
    if(id==='agreed')assert.equal(await p.locator('.overview h2').textContent(),'All in a row')
    await shot(p,id==='quackathon'?'unsettled':id)
    if(id==='quackathon'){
      await tab(3)
      await p.getByText(/moved to Direct read/).waitFor()
      await shot(p,'failover')
    }
  }
  if(width===1280||width===390){
    await open(p,'/?replay=1','.swimming')
    await p.waitForTimeout(1000)
    await shot(p,'replay-1')
    await p.locator('.swimming .bird').nth(5).waitFor()
    await p.waitForTimeout(1160)
    await shot(p,'replay-2')
    await p.locator('.liveRow').first().waitFor()
    await p.waitForTimeout(1550)
    await shot(p,'replay-3')
    await p.locator('.overview').waitFor()
    assert.equal(new URL(p.url()).pathname,'/r/quackathon')
    await practice(p)
  }
  await p.close()
  console.log(width,'complete')
}
async function stress() {
  const p=await pageFor(768)
  const data=structuredClone(report)
  const q=data.questions.find(x=>x.state==='disagree')
  data.subject.title='A very long event name '+ 'a'.repeat(115)
  q.label='How long is the build for teams entering from different time zones and venues?'
  q.rows[0].display='Within two working days of the date on the confirmation email, before 8 pm local time'
  const example=data.claims.find(c=>q.rows[0].claimIds.includes(c.id))
  for(let i=0;i<3;i++){
    data.sources.push({...data.sources[1],id:'long'+i,title:'A very long source '+ 'z'.repeat(60),url:'https://example.org/'+i})
    data.claims.push({...example,id:'test'+i,sourceId:'long'+i})
    q.rows[0].claimIds.push('test'+i)
  }
  data.sources.push({...data.sources[1],id:'offline',title:'Unavailable page',status:'failed',reason:'The page did not respond.'})
  await p.route('**/api/report?id=stress',r=>r.fulfill({json:data}))
  await open(p,'/r/stress','.overview')
  assert.equal(await p.locator('#question-'+q.id+' .queue button').count(),7)
  assert.equal(await p.evaluate(()=>document.getAnimations().length),0)
  for(const width of [768,390,1280,1440]){
    await p.setViewportSize({width,height:844})
    await shot(p,'long')
    await p.locator('.failedList button').click()
    await p.locator('dialog').getByText('The page did not respond.').waitFor()
    await p.keyboard.press('Escape')
  }
  await p.close()
  console.log('Seven sources, long text, failed evidence and reduced motion complete')
}
try {
  await stress()
  for(const width of [768,1440])await test(width)
  await Promise.all([test(1280),test(390)])
  console.log('Console, page, network and overflow errors:',JSON.stringify(errors))
  assert.deepEqual(errors,[])
} finally {await browser.close()}
