import { useState } from 'react'
import { Head, R } from '../components/Reveal'
import { ALERTS, binById } from '../data'
export default function Alertas() {
  const [f, setF] = useState('todos')
  const n = (s) => ALERTS.filter((a) => a.sev === s).length
  const tabs = [['todos', 'TODOS', ALERTS.length], ['atencao', 'ATENÇÃO', n('atencao')], ['critico', 'CRÍTICO', n('critico')], ['resolvido', 'RESOLVIDOS', n('resolvido')]]
  const list = ALERTS.filter((a) => f === 'todos' || a.sev === f)
  return (
    <div className="wrap">
      <Head kicker="Histórico completo" title="ALERTAS" sub="Todos os alertas gerados pelas lixeiras do campus, com filtro por gravidade." />
      <div className="filters">{tabs.map(([k, l, c]) => (
        <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{k !== 'todos' && <i className={'dot ' + (k === 'resolvido' ? 'ok' : k)} />}{l} ({c})</button>))}</div>
      {['Hoje', 'Ontem'].map((d) => { const l = list.filter((a) => a.day === d); return l.length > 0 && (
        <section key={d}><h2 className="sub">{d.toUpperCase()}</h2>
          {l.map((a, i) => (
            <R key={a.id} d={i} className={'card alert ' + a.sev}><i className="bar2" /><div><h3>{binById(a.bin).name}</h3><p>{a.msg}</p></div><time>{a.time}</time></R>))}
        </section>) })}
      {!list.length && <p className="empty">Nenhum alerta neste filtro.</p>}
    </div>
  )
}
