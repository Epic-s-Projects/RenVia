import { useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import iLixeira from '../assets/lixeira.svg'
import iAlerta from '../assets/alerta.svg'
import iOnline from '../assets/online.svg'
import iLeitura from '../assets/leitura.svg'
import iLocal from '../assets/local.svg'
import iRota from '../assets/rota.svg'
import iAviso from '../assets/aviso.svg'
import { R, Count } from '../components/Reveal'
import BinGrid from '../components/BinGrid'
import { BINS } from '../data'
import { useApp } from '../App'
export default function Home() {
  const { name, addToRoute, route } = useApp(), [q, setQ] = useState('')
  const crit = BINS.filter((b) => b.occ >= 75).sort((a, b) => b.occ - a.occ).slice(0, 3)
  const list = BINS.filter((b) => (b.name + b.where).toLowerCase().includes(q.toLowerCase())).slice(0, 6)
  const stats = [
    ['Lixeiras cadastradas', <Count to={24} />, 'distribuídas em 6 blocos do campus', iLixeira],
    ['Situações críticas', <Count to={3} />, 'acima de 85% de ocupação', iAlerta],
    ['Dispositivos online', <><Count to={22} />/24</>, '91% da rede ativa', iOnline],
    ['Última leitura', 'há 3 min', 'sensor mais recente: Bloco C', iLeitura],
  ]
  return (
    <>
      <R as="section" className="pagehead wrap"><em>Painel de Monitoramento</em><h1>PAINEL GERAL</h1>
        <p className="lead">Olá, {name}. Este é o resumo das lixeiras inteligentes do campus nas últimas 24 horas.</p>
        <small>Atualização automática a cada 5 minutos · Última sincronização: há 3 min</small></R>
      <section className="grid4 wrap">
        {stats.map(([t, v, s, Ic], i) => (
          <R key={t} d={i} className="card stat"><Icon src={Ic} size={110} className="ghost" /><h4>{t}</h4><strong>{v}</strong><p>{s}</p></R>
        ))}
      </section>
      <section className="dark blob">
        <R className="wrap right"><em>Requer atenção imediata</em><h2>SITUAÇÕES CRÍTICAS</h2></R>
        <div className="wrap stack">
          {crit.map((b, i) => (
            <R key={b.id} d={i} className="crit">
              <div className="gauge"><i className={b.status} style={{ '--h': b.occ + '%' }} /><b>{b.occ}%</b></div>
              <div><span className={'tag ' + b.status}>{b.status === 'critico' ? 'Crítico' : 'Alerta'}</span>
                <h3>LIXEIRA · {b.name.toUpperCase()}</h3>
                <p>{b.where} · {b.temp ? b.temp + '°C' : 'sensor offline'} · última leitura há {b.min} min</p>
                <Link to="/lixeiras">Ver detalhes</Link>
                <button className="link" disabled={route.some((s) => s.id === b.id)} onClick={() => addToRoute(b.id)}>
                  {route.some((s) => s.id === b.id) ? 'Na rota' : 'Adicionar à rota'}</button></div>
            </R>
          ))}
        </div>
      </section>
      <section className="wrap">
        <R className="split"><div className="pagehead flat"><em>Pontos de descarte</em><h2 className="big">LIXEIRAS MONITORADAS</h2></div>
          <label className="search">Buscar lixeira por nome ou local<input placeholder="Ex.: Biblioteca, Bloco A…" value={q} onChange={(e) => setQ(e.target.value)} /></label></R>
        <BinGrid bins={list} />
        <Link className="more" to="/lixeiras">Ver todas as lixeiras →</Link>
      </section>
      <section className="quick dots">
        <R className="wrap right"><em>Continue por aqui</em><h2>ACESSO RÁPIDO</h2></R>
        <div className="wrap grid3">
          {[[iLocal, 'Mapa de lixeiras', 'Veja a localização de todas as lixeiras no mapa do campus, coloridas por situação.', 'Abrir mapa', '/mapa'],
            [iRota, 'Rota de coleta', 'Rota calculada automaticamente priorizando as lixeiras em estado crítico.', 'Ver rota de hoje', '/rota'],
            [iAviso, 'Alertas', 'Histórico completo de alertas, com filtros por bloco, período e gravidade.', 'Ver histórico', '/alertas']].map(([Ic, t, d, a, to], i) => (
            <R key={t} d={i}><Link to={to} className="card qcard"><Icon src={Ic} size={44} className="purple" /><h3>{t.toUpperCase()}</h3><p>{d}</p><b>{a}</b></Link></R>
          ))}
        </div>
      </section>
    </>
  )
}
