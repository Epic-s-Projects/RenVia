import { useState } from 'react'
import { AHead } from '../../components/AdminLayout'
import BinGrid from '../../components/BinGrid'
import { BINS, LABEL } from '../../data'

export default function AdminLixeiras() {
  const [f, setF] = useState('todas'), [q, setQ] = useState('')
  const n = (s) => BINS.filter((b) => b.status === s).length
  const list = BINS.filter((b) => (f === 'todas' || b.status === f) && (b.name + b.where).toLowerCase().includes(q.toLowerCase()))
  const tabs = [['todas', 'Todas', BINS.length], ...['ok', 'atencao', 'critico', 'offline'].map((s) => [s, LABEL[s], n(s)])]
  return (
    <>
      <AHead title="Lixeiras" sub="Todas as lixeiras monitoradas, com ocupação e temperatura." />
      <div className="apage">
        <div className="atools">
          <input className="ainput" placeholder="Buscar lixeira por nome ou local" aria-label="Buscar lixeira" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="afilters">{tabs.map(([k, l, c]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l} ({c})</button>)}</div>
        </div>
        <BinGrid bins={list} />
      </div>
    </>
  )
}
