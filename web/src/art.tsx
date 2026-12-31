import type { ChannelKind } from '../../src/shared/room'
import type { SourceKind } from './api'

export function Icon({ name, size = 21 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={paths[name]}/></svg>
}
const paths = {
  vote: 'M5 20V10M12 20V4M19 20v-7', find: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16 16l5 5',
  link: 'M10 13a5 5 0 0 0 7 .2l4-4a5 5 0 0 0-7-7l-2.2 2.2M14 11a5 5 0 0 0-7-.2l-4 4a5 5 0 0 0 7 7l2-2',
  arrow: 'M4 12h16m-7-7 7 7-7 7', plus: 'M5 12h14M12 5v14', close: 'M5 5l14 14M19 5 5 19',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2', check: 'M4 12l5 5L20 6',
  external: 'M14 4h6v6M20 4 10 14M10 5H4v15h15v-6',
  retry: 'M4 10a8 8 0 1 1 1 7M4 4v6h6', down: 'M6 9l6 6 6-6',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  crown: 'M3 6l5 5 4-7 4 7 5-5-2 11H5zM6 20h12',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  note: 'M5 3h14v13l-5 5H5zM14 21v-5h5M9 8h6M9 12h4',
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z',
  inbox: 'M3 13 6 4h12l3 9v7H3zM3 13h5l2 3h4l2-3h5',
  chats: 'M4 4h13v10H9l-5 4zM20 9v11l-4-3h-5',
  facts: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  people: 'M15 20v-1a6 6 0 0 0-12 0v1M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4.5a4 4 0 0 1 0 7M18 14q4 1 4 6',
  plug: 'M9 3v6m6-6v6M6 9h12v2a6 6 0 0 1-12 0zM12 17v4',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v4',
  send: 'M12 20V5M5 11l7-7 7 7', pin: 'M9 4h6l-1 6 4 4H6l4-4zM12 14v7',
  heart: 'M12 20 4 12C0 7 7 1 12 7c5-6 12 0 8 5z', shield: 'M12 3 4 6v6q0 6 8 9 8-3 8-9V6zM12 8v5m0 3v.01',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 1H4zM10 21h4', pen: 'M4 20l1-5L16 4l4 4L9 19z', quiet: 'M5 12h14'
}

/** Three footprints in a row, and the one in front knows the way. */
const FOOT = 'M -3.5 7.5 C -4.3 4.5 -5.7 1 -9 -1.3 C -13.6 -4.5 -9 -10.1 -5.7 -6.6 C -4.1 -4.9 -4.4 -2.4 -2.9 -2.6 C -1.5 -2.8 -2.1 -5.5 -2.7 -7.9 C -4 -13.9 4.1 -14 2.9 -8 C 2.4 -5.7 1.6 -3.2 3 -2.9 C 4.7 -2.5 4.7 -5.6 6.3 -7.5 C 9.6 -11.2 14 -5.7 10 -2.6 C 6 0.5 5.1 3.1 4.1 7.2 C 3.2 11.1 -2.5 11.4 -3.5 7.5 Z'
export function Mark({ size = 36 }: { size?: number }) {
  return <svg class="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="15" fill="#123f40"/>
    <path fill="#fffdf6" transform="translate(12.2 48.5) rotate(27) scale(.68)" d={FOOT}/>
    <path fill="#fffdf6" transform="translate(27.5 33.2) rotate(52) scale(.8)" d={FOOT}/>
    <path fill="#ffcf45" transform="translate(47 17.5) rotate(31)" d={FOOT}/>
  </svg>
}

export type Pose = 'main' | 'wave' | 'think' | 'announce' | 'carry' | 'rescue' | 'shield' | 'sleep' | 'party' | 'oops' | 'read' | 'bridge'
/** The one who keeps the pond. */
export function Keeper({ pose = 'main', size = 120, className = '' }: { pose?: Pose; size?: number; className?: string }) {
  return <img class={'keeper ' + className} src={'/keeper/' + pose + '.webp'} width={size} height={size} alt="" draggable={false} decoding="async"/>
}

/** The four chat services keep their own sign, so that nobody has to guess. */
const SIGNS: Partial<Record<ChannelKind, string>> = {
  discord: 'M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z',
  telegram: 'M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z',
  whatsapp: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z',
  slack: 'M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313zM8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312zM18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312zM15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z'
}
const LINES: Record<string, string> = {
  page: 'M4 5h16v14H4zM4 9h16', email: 'M3 6h18v13H3zM3 7l9 7 9-7',
  site: 'M4 5h16v14H4zM4 9h16', listing: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', slides: 'M3 5h18v11H3zM12 16v4M8 20h8',
  pdf: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6', docs: 'M6 3h9l4 4v14H6zM9 12h6M9 16h6', repo: 'M8 7 3 12l5 5M16 7l5 5-5 5',
  video: 'M4 5h16v14H4zM10 9v6l5-3z', social: 'M4 5h16v11h-8l-5 4v-4H4z', pasted: 'M5 4h14v11l-5 5H5zM14 20v-5h5'
}
export const COLORS: Record<string, string> = {
  discord: '#5865f2', telegram: '#2aabee', whatsapp: '#1fa855', slack: '#8a3a8a', email: '#e0862a', page: '#3fb28a',
  site: '#3fb28a', listing: '#e0862a', slides: '#f26b4e', pdf: '#f26b4e', docs: '#2aabee', repo: '#536796', video: '#d9476a', social: '#8a5bd1', pasted: '#c99a12'
}
export function Sign({ kind, size = 18, plain = false }: { kind: ChannelKind | SourceKind; size?: number; plain?: boolean }) {
  const sign = SIGNS[kind as ChannelKind]
  return <svg class="sign" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={plain ? undefined : { color: COLORS[kind] }}>
    {sign ? <path fill="currentColor" d={sign}/> : <path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d={LINES[kind] ?? LINES.page}/>}
  </svg>
}

/** Every place where people read about the event is a paper boat. A boat that says something else drifts out of the row. */
export function Boat({ kind = 'site', className = '', visitor = false }: { kind?: ChannelKind | SourceKind; className?: string; visitor?: boolean }) {
  const color = visitor ? '#8b9a97' : COLORS[kind] ?? COLORS.site
  const sign = SIGNS[kind as ChannelKind]
  return <svg viewBox="0 0 150 116" class={'boat ' + className} aria-hidden="true">
    <ellipse cx="75" cy="101" rx="56" ry="6" fill="#0f6b6f" opacity=".16"/>
    <g class="hull" stroke="#123f40" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round">
      <path d="M75 10 116 66H34Z" fill="#fffdf6"/>
      <path d="M75 10 34 66h41Z" fill="#eef1e4" stroke="none"/>
      <path d="M75 10 116 66H34Z" fill="none"/>
      <path d="M8 52 42 66h66l34-14-23 43Q75 104 31 95Z" fill={color}/>
      <path d="M8 52 42 66 31 95Z" fill="#000" opacity=".13" stroke="none"/>
      <path d="M142 52 108 66l11 29Z" fill="#fff" opacity=".2" stroke="none"/>
      <path d="M8 52 42 66h66l34-14-23 43Q75 104 31 95Z" fill="none"/>
    </g>
    <g transform="translate(64.5 37.5) scale(.9)" style={{ color }}>{sign ? <path fill="currentColor" d={sign}/> :
      <path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d={LINES[kind] ?? LINES.page}/>}</g>
  </svg>
}

export function Parade() {
  return <div class="parade" aria-hidden="true">
    <Boat/><Boat kind="slides"/><Boat kind="listing"/>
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
      <path d="M0 131Q167 130 293 139T613 141Q892 131 1027 141T1440 123V180H0" fill="#b9e6e2"/>
    </svg>
    <div class="lake"><div class="ripples"/></div>
    <Bank/><Bank right/><Lily/><Lily right/>
  </div>
}
