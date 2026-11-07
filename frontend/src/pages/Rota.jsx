import { Head, R, Count } from '../components/Reveal'
import { binById } from '../data'
import { useApp } from '../App'
export default function Rota() {
  const { route, started, setStarted, collectNext } = useApp()
  const done = route.filter((s) => s.done).length, end = done === route.length
  const stats = [['Paradas na rota', <Count to={route.length} />], ['Distância estimada', (route.length * 0.24).toFixed(1).replace('.', ',') + ' km'],
    ['Tempo estimado', route.length * 7 + ' min'], ['Progresso', `${done} de ${route.length}`]]
  return (
    <div className="wrap">
      <Head kicker="Rota otimizada de hoje" title="ROTA DE COLETA" sub="Sequência calculada automaticamente, priorizando as lixeiras em estado crítico e a proximidade entre pontos." />
      <div className="grid4">{stats.map(([t, v], i) => <R key={t} d={i} className="card stat s2"><h4>{t}</h4><strong>{v}</strong></R>)}</div>
      <div className="split mt"><h2 className="steps">Paradas, em ordem</h2>
        <button className="btn dk" disabled={end} onClick={() => (started ? collectNext() : setStarted(true))}>{end ? 'Rota concluída' : started ? 'Registrar coleta' : 'Iniciar rota'}</button></div>
      <ol className="timeline">
        {route.map((s, i) => { const b = binById(s.id); return (
          <R as="li" key={s.id} d={i} className={s.done ? 'done' : ''}><span className="num">{i + 1}</span>
            <div className="card stop"><div><h3>{b.name}</h3><p>{b.where} · {s.done ? `estava em ${b.occ}% de ocupação` : `${b.occ}% de ocupação`}</p></div>
              <em>{s.done ? `Coletado às ${s.done}` : `Previsto: ${s.eta}`}</em></div></R>) })}
      </ol>
    </div>
  )
}
