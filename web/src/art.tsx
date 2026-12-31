import type { SourceKind } from './api'

const ink = '#103552'
export function Icon({ name, size = 21 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]}/></svg>
}
const paths = {
  link: 'M10 13a5 5 0 0 0 7 .2l4-4a5 5 0 0 0-7-7l-2.2 2.2M14 11a5 5 0 0 0-7-.2l-4 4a5 5 0 0 0 7 7l2-2',
  arrow: 'M4 12h16m-7-7 7 7-7 7', plus: 'M5 12h14M12 5v14', close: 'M5 5l14 14M19 5 5 19',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2', check: 'M4 12l5 5L20 6',
  external: 'M14 4h6v6M20 4 10 14M10 5H4v15h15v-6',
  retry: 'M4 10a8 8 0 1 1 1 7M4 4v6h6', down: 'M6 9l6 6 6-6',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  crown: 'M3 6l5 5 4-7 4 7 5-5-2 11H5zM6 20h12',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  note: 'M5 3h14v13l-5 5H5zM14 21v-5h5M9 8h6M9 12h4'
}

export function Duck({ kind = 'site', className = '', visitor = false }: { kind?: SourceKind; className?: string; visitor?: boolean }) {
  const mallard = kind === 'listing'
  const slides = kind === 'slides' || kind === 'pdf'
  const head = mallard ? '#117763' : slides || kind === 'video' ? '#fffdf2' : kind === 'repo' ? '#536796' : '#ffcb32'
  const body = mallard ? '#bd6339' : head
  const wing = mallard ? '#92614b' : head === '#fffdf2' ? '#e0e7ea' : head === '#536796' ? '#37486e' : '#f5a51c'
  const glasses = slides || kind === 'docs' || kind === 'repo'
  return <svg viewBox="0 0 150 116" class={'duck ' + className} aria-hidden="true">
    <ellipse cx="77" cy="102" rx="59" ry="5" fill="#169ac3" opacity=".28"/>
    <path d="M39 60C33 71 16 83 32 96Q44 106 92 102C116 100 134 84 137 61Q126 67 114 63Q97 55 68 61L60 48Z" fill={body}/>
    <path d="M60 79C69 62 91 67 102 70Q114 74 126 68Q121 80 113 83L117 84Q107 97 82 96Q57 95 60 79Z" fill={wing}/>
    <path d="M78 81q7 5 13 2m2-5q7 4 13 1" stroke={mallard ? '#704433' : head === '#fffdf2' ? '#b5cbd5' : '#ca7716'} stroke-width="3.2" fill="none" stroke-linecap="round"/>
    <path d="M36 62L41 55 70 53 75 63Q61 76 36 62" fill={mallard ? '#fff8d8' : head}/>
    <g class="duckHead">
    <path d="M20 43C20 24 31 16 48 16C67 16 76 29 74 46C72 62 58 68 42 65Q19 63 20 43" fill={head}/>
    <path d="M23 43Q16 48 5 46Q4 52 12 55L9 57Q18 63 30 54Z" fill={mallard ? '#ffb92e' : '#fa6d23'}/>
    <path d="M11 54Q19 55 23 52" fill="none" stroke="#b84618" stroke-width="1.8" stroke-linecap="round"/>
    <ellipse cx="36" cy="40" rx="4.2" ry="5.4" fill={mallard || kind === 'repo' ? '#092335' : '#102641'}/>
    <circle cx="37.4" cy="38.2" r="1.45" fill="white"/>
    {!mallard && <ellipse cx="48" cy="51" rx="6.6" ry="3.5" fill="#f38465" opacity=".7"/>}
    {kind === 'site' && visitor && <g>
      <path d="M20 25Q28 3 57 9Q69 12 74 29L57 23Q34 20 20 25" fill="#0d877d"/>
      <path d="M10 25Q48 12 85 28Q77 35 59 30Q39 24 10 30Z" fill="#17635d"/>
      <path d="M39 65Q59 72 74 58L77 65Q52 80 39 70Z" fill="#e7597b"/>
    </g>}
    {kind === 'site' && !visitor && <g>
      <path d="M37 63Q55 69 73 56L77 63Q61 77 34 69Z" fill="#dd4228"/>
      <path d="M72 61q9-8 24-5l-6 4 6 4q-15 4-24 0l10 11-10-2-3-9" fill="#ee5232"/>
      <g transform="rotate(6 47 21)">
        <path d="M25 22Q12 13 27 7Q47-1 72 9Q83 15 68 24Z" fill="#fffef9" stroke={ink} stroke-width="2.6"/>
        <path d="M24 18Q47 14 71 20L69 27Q49 22 35 25Q17 32 10 26Q9 22 24 21Z" fill={ink}/>
        <circle cx="47" cy="16" r="6.5" fill="#ffcc43" stroke={ink} stroke-width="2.5"/>
        <path d="M47 13v6m-3-3q3 6 6 0" fill="none" stroke={ink} stroke-width="1.6"/>
      </g>
    </g>}
    {mallard && <g>
      <path d="M21 29C24 11 42 5 58 12Q70 16 72 28Q46 24 21 29" fill="#2260a6"/>
      <path d="M15 27Q26 20 55 24L39 29Q16 34 9 29Z" fill="#123966"/>
      <path d="M44 10q3-5 9 0" stroke={ink} stroke-width="3" fill="none"/>
      <path d="M48 13q7 3 9 10" fill="none" stroke="#164c83" stroke-width="2"/>
    </g>}
    {slides && <g transform="rotate(10 49 23)">
      <circle cx="55" cy="8" r="6.5" fill="#e94632"/>
      <path d="M24 23C26 2 66-2 71 25" fill="#ff6749"/>
      <path d="M41 10q-5 5-5 12m15-12-1 11m9-9 3 10" fill="none" stroke="#d63e2f" stroke-width="2.4"/>
      <path d="M24 21Q47 17 71 22L73 30Q39 25 21 30Z" fill="#e8482c"/>
    </g>}
    {glasses && <g stroke={ink} fill="none" stroke-width="3">
      <circle cx="36" cy="41" r="10"/><path d="M46 40l23-4M26 40l-7-1"/>
    </g>}
    {kind === 'video' && <g fill={ink}><path d="M21 38C16 3 72 4 70 42" stroke={ink} stroke-width="6" fill="none"/><rect x="58" y="30" width="17" height="25" rx="7"/><path d="M63 37l8 5-8 5" fill="#fff"/></g>}
    {kind === 'pasted' && <g transform="rotate(-9 50 21)"><path d="M20 27L36 5 52 13 62 4 76 26Z" fill="#fa7248"/><path d="M20 27L74 25 33 14Z" fill="#fff"/></g>}
    {kind === 'social' && <path d="M32 18Q39 0 50 16Q66-2 68 19L48 18Z" fill="#cf3360"/>}
    </g>
    <path d="M17 101h30m14 3h47m9-5h14" stroke="#fff" stroke-width="3.5" stroke-linecap="round" fill="none"/>
  </svg>
}

export function Parade() {
  return <div class="parade" aria-hidden="true">
    <Duck/><Duck kind="slides"/><Duck kind="listing"/>
  </div>
}

export function Bank({ right = false }: { right?: boolean }) {
  return <svg class={'bank ' + (right ? 'right' : '')} viewBox="0 0 420 315" aria-hidden="true">
    <path d="M-10 305Q37 137 154 91Q86 171 88 316M-12 285Q45 135 2 19Q72 110 49 284M60 289Q89 191 231 162Q151 202 118 299" fill="#3da37a"/>
    <g stroke="#206d54" stroke-width="6" fill="none">
      <path d="M28 304Q84 194 81 63M72 315Q125 206 164 132"/>
    </g>
    <path d="M81 71L79 28M161 139L177 99" stroke="#914b29" stroke-width="17" stroke-linecap="round"/>
    <path d="M79 18v-9M181 91l4-9" stroke="#713920" stroke-width="3.5" stroke-linecap="round"/>
    <path d="M-5 320V130Q42 157 50 272Q57 193 118 138Q87 221 95 284Q109 247 177 220L126 320" fill="#116b59"/>
    <path d="M-3 210Q38 233 59 314Q61 264 150 191Q115 247 106 299Q152 242 219 245L139 321H0" fill="#218b62"/>
    <path d="M-10 318V263Q37 278 48 311Q44 282 34 263Q68 274 85 316Q113 281 153 282L117 320" fill="#0b594d"/>
  </svg>
}
export function Lily({ right = false }: { right?: boolean }) {
  return <svg class={'lily ' + (right ? 'right' : '')} viewBox="0 0 210 90" aria-hidden="true">
    <ellipse cx="108" cy="68" rx="92" ry="13" fill="#2391af" opacity=".32"/>
    <path d="M23 64C16 42 142 37 166 59Q170 63 166 66L129 64 151 73C91 85 29 76 23 64" fill="#319a67"/>
    <path d="M23 61C16 39 142 34 166 56Q170 60 166 63L129 61 151 70C91 82 29 73 23 61" fill="#6abe65"/>
    <path d="M4 75h32m125 1h30m-13-23h22" fill="none" stroke="#dcfaff" stroke-width="3.5" stroke-linecap="round"/>
    {!right && <g><path d="M95 59Q63 53 66 22Q81 24 86 37Q82 22 94 7Q108 20 105 36Q111 23 126 21Q126 53 95 59" fill="#ec6384"/>
      <path d="M95 59Q62 62 54 36Q75 34 91 49Q86 35 95 25Q106 32 102 48Q115 35 136 36Q128 59 95 59" fill="#ff9bab"/>
      <path d="M73 50Q95 45 112 50Q95 65 73 50" fill="#fff0c2"/></g>}
  </svg>
}
export function Scenery() {
  return <div class="scenery" aria-hidden="true">
    <svg class="sky" viewBox="0 0 1440 480" preserveAspectRatio="xMidYMin slice">
      <circle cx="1060" cy="148" r="70" fill="#ffe69a"/>
      <g fill="#fff" opacity=".88">
        <path d="M-32 151Q5 111 49 121C48 55 147 26 176 103Q229 88 247 137Q298 130 313 155Q123 165-32 151"/>
        <path d="M1139 216Q1148 191 1200 191Q1205 154 1253 161C1279 85 1393 104 1398 179Q1430 159 1483 197V218Z"/>
        <path d="M899 89q8-15 36-13q26-47 64-4q33-5 43 16Z"/>
      </g>
      <path d="M279 238q20-5 29 10q6-20 27-22m-97-19q14-3 20 7q4-14 18-16m846 103q15-5 24 6q3-16 18-19" fill="none" stroke="#508aa4" stroke-linecap="round" stroke-width="4"/>
    </svg>
    <svg class="shore" viewBox="0 0 1440 180" preserveAspectRatio="none">
      <path d="M0 0Q99 104 329 113T720 145Q890 135 1162 104Q1322 78 1440 0V180H0" fill="#9ad8a1"/>
      <path d="M0 47Q115 69 176 104Q344 106 544 143H892Q1093 90 1238 98Q1380 36 1440 45V180H0" fill="#63bb8c"/>
      <path d="M0 89Q91 80 182 121Q251 111 339 143Q745 132 1023 145Q1096 133 1172 130Q1312 91 1440 86V180H0" fill="#3d9f7c"/>
      <path d="M0 131Q167 130 293 139T613 141Q892 131 1027 141T1440 123V180H0" fill="#87d9f0"/>
    </svg>
    <div class="lake"><div class="ripples"/></div>
    <Bank/><Bank right/><Lily/><Lily right/>
  </div>
}
