import { useState } from 'react'
import { R } from './Reveal'
import { LABEL } from '../data'
const ago = (m) => `há ${m} min`
export default function BinGrid({ bins }) {
  const [sel, setSel] = useState(null)
  return (
    <>
      <div className="grid3">
        {bins.map((b, i) => (
          <R key={b.id} d={i % 3} className="card bin">
            <div className="row"><h3>{b.name}</h3><span className={'tag ' + b.status}>{LABEL[b.status]}</span></div>
            <div className="bar"><i className={b.status} style={{ '--w': b.occ + '%' }} /></div>
            <dl>
              <div><dt>Ocupação</dt><dd>{b.occ}%</dd></div>
              <div><dt>Temperatura</dt><dd>{b.temp ? b.temp + '°C' : '-'}</dd></div>
              <div><dt>Status</dt><dd>Online</dd></div>
              <div><dt>Última leitura</dt><dd>{ago(b.min)}</dd></div>
            </dl>
            <button className="link" onClick={() => setSel(b)}>Ver detalhes</button>
          </R>
        ))}
        {!bins.length && <p className="empty">Nenhuma lixeira encontrada.</p>}
      </div>
      {sel && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setSel(null)}>
          <div className="card" onClick={(e) => e.stopPropagation()}>
            <span className={'tag ' + sel.status}>{LABEL[sel.status]}</span>
            <h2>{sel.name}</h2><p>{sel.code} · {sel.where}</p>
            <div className="bar big"><i className={sel.status} style={{ width: sel.occ + '%' }} /></div>
            <p><b>{sel.occ}%</b> de ocupação · {sel.temp ? sel.temp + '°C' : 'sem leitura de temperatura'} · {ago(sel.min)}</p>
            <button className="btn dk" onClick={() => setSel(null)}>Fechar</button>
          </div>
        </div>
      )}
    </>
  )
}
