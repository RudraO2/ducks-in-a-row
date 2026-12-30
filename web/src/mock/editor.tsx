import { useState } from 'preact/hooks'
import { fields, values } from './index'

export function Editor() {
  const [, , pond, page] = location.pathname.split('/')
  const [current, set] = useState(() => values(pond,page))
  const [saved, save] = useState(false)
  return <main class="wrap report">
    <h1>Paper Boat Weekend</h1>
    <p>Two days to design a boat that crosses the college pond.</p>
    <section class="choices">
      <h2>Change this page</h2>
      {fields.map((field,i) => <label key={field.name}>{field.name}
        <select value={current[i]} onChange={e => {
          const next = current.slice()
          next[i] = Number(e.currentTarget.value)
          sessionStorage.setItem(pond + '/' + page, JSON.stringify(next))
          set(next)
          save(true)
        }}>
          {field.values.map((value,index) => <option key={value} value={index}>{value}</option>)}
        </select>
      </label>)}
      <p role="status">{saved ? 'Change saved. Go back to the report.' : 'Changes save as you choose.'}</p>
    </section>
  </main>
}

