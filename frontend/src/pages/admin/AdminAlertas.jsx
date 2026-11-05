import { useState } from 'react'
import { AHead } from '../../components/AdminLayout'
import { ALERTS, binById } from '../../data'

export default function AdminAlertas() {
  const [f, setF] = useState('todos')
  const n = (s) => ALERTS.filter((a) => a.sev === s).length
  const tabs = [['todos', 'Todos', ALERTS.length], ['atencao', 'Atenção', n('atencao')], ['critico', 'Crítico', n('critico')], ['resolvido', 'Resolvidos', n('resolvido')]]
  const list = ALERTS.filter((a) => f === 'todos' || a.sev === f)
  return (
    <>
      <AHead title="Alertas" sub="Histórico de alertas gerados pelas lixeiras, por gravidade." />
      <div className="apage">
        <div className="afilters">{tabs.map(([k, l, c]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l} ({c})</button>)}</div>
        <div className="astack">
          {list.map((a) => (
            <div key={a.id} className={'acard aalert ' + a.sev}><i className="bar2" /><div><h3>{binById(a.bin).name}</h3><p>{a.msg}</p></div><time>{a.day}, {a.time}</time></div>
          ))}
          {!list.length && <p className="aempty">Nenhum alerta neste filtro.</p>}
        </div>
      </div>
    </>
  )
}
