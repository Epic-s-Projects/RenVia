import { useState } from 'react'
import { Head } from '../components/Reveal'
import BinGrid from '../components/BinGrid'
import { BINS, LABEL } from '../data'
export default function Lixeiras() {
  const [f, setF] = useState('todas'), [q, setQ] = useState('')
  const n = (s) => BINS.filter((b) => b.status === s).length
  const list = BINS.filter((b) => (f === 'todas' || b.status === f) && (b.name + b.where).toLowerCase().includes(q.toLowerCase()))
  const tabs = [['todas', 'TODAS', BINS.length], ...['ok', 'atencao', 'critico', 'offline'].map((s) => [s, LABEL[s].toUpperCase(), n(s)])]
  return (
    <div className="wrap">
      <div className="split">
        <Head kicker="Pontos de descarte" title="LIXEIRAS MONITORADAS" sub="24 lixeiras cadastradas em 6 blocos do campus." />
        <label className="search">Buscar lixeira por nome ou local<input placeholder="Ex.: Biblioteca, Bloco A…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <div className="filters">{tabs.map(([k, l, c]) => (
        <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{k !== 'todas' && <i className={'dot ' + k} />}{l} ({c})</button>))}</div>
      <BinGrid bins={list} />
    </div>
  )
}
