import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Head, R } from '../components/Reveal'
import { BINS, LABEL } from '../data'
import { useApp } from '../App'
// Posições aproximadas (% do mapa). Ajuste conforme as coordenadas reais dos sensores.
const POS = { 1: [48, 38], 2: [56, 46], 3: [40, 52], 4: [30, 70], 5: [64, 66], 6: [26, 30], 7: [70, 34], 8: [18, 56], 9: [52, 80] }
export default function Mapa() {
  const [sel, setSel] = useState(null), nav = useNavigate(), { addToRoute } = useApp()
  const n = (s) => BINS.filter((b) => b.status === s).length
  const calc = () => { BINS.filter((b) => b.status === 'critico').forEach((b) => addToRoute(b.id)); nav('/rota') }
  return (
    <div className="wrap">
      <Head kicker="Campus FHO" title="MAPA DE LIXEIRAS" sub="Localização de todas as lixeiras inteligentes do campus, coloridas pela situação atual. Toque em um marcador para ver os detalhes." />
      <div className="mapgrid">
        <R className="map">
          <iframe title="Mapa do campus" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=-47.3905,-22.3600,-47.3775,-22.3500&layer=mapnik" />
          {BINS.map((b) => (
            <button key={b.id} className={'pin ' + b.status + (sel?.id === b.id ? ' sel' : '')} style={{ left: POS[b.id][0] + '%', top: POS[b.id][1] + '%' }}
              aria-label={b.name} onClick={() => setSel(b)} />
          ))}
          {sel && <div className="popup"><b>{sel.code} · {sel.name}</b><span>{sel.occ}% · {LABEL[sel.status]}</span></div>}
        </R>
        <div>
          <R className="card panelc"><h2>RESUMO DE STATUS</h2><small>Exibindo todas as {BINS.length} lixeiras</small>
            {['ok', 'atencao', 'critico', 'offline'].map((s) => <div key={s} className={'srow ' + s}><span><i className={'dot ' + s} />{LABEL[s].toUpperCase()}</span><b>{n(s)}</b></div>)}</R>
          <h2 className="sub">LIXEIRAS NO MAPA</h2>
          {BINS.map((b, i) => (
            <R key={b.id} d={i % 4}><button className={'lrow' + (sel?.id === b.id ? ' sel' : '')} onClick={() => setSel(b)}>
              {b.code} · {b.name.split(' · ')[0]}<span className={'tag ' + b.status}>{LABEL[b.status].toUpperCase()}</span></button></R>
          ))}
          <button className="btn ghostb" onClick={calc}>CALCULAR ROTAS COM ESSAS LIXEIRAS</button>
        </div>
      </div>
    </div>
  )
}
