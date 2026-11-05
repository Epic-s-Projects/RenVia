import { useState } from 'react'
import { AHead } from '../../components/AdminLayout'

const KEY = 'renvia_config'
const def = { atencao: 60, critico: 85, notificar: true }
export default function Configuracoes() {
  const [c, setC] = useState(() => { try { return { ...def, ...JSON.parse(localStorage.getItem(KEY)) } } catch { return def } })
  const [saved, setSaved] = useState(false)
  const save = (e) => { e.preventDefault(); if (c.atencao >= c.critico) return alert('O limite de atenção deve ser menor que o crítico.'); localStorage.setItem(KEY, JSON.stringify(c)); setSaved(true) }
  const num = (k) => (e) => { setSaved(false); setC({ ...c, [k]: Math.min(100, Math.max(1, +e.target.value || 0)) }) }
  return (
    <>
      <AHead title="Configurações" sub="Limites de ocupação usados para gerar alertas." />
      <form className="apage" onSubmit={save}>
        <section className="acard">
          <h2 className="atitle">Alertas de ocupação</h2>
          <div className="fgrid">
            <div className="fld"><label htmlFor="at">LIMITE DE ATENÇÃO (%)</label><input id="at" className="ainput" type="number" value={c.atencao} onChange={num('atencao')} /></div>
            <div className="fld"><label htmlFor="cr">LIMITE CRÍTICO (%)</label><input id="cr" className="ainput" type="number" value={c.critico} onChange={num('critico')} /></div>
          </div>
          <label className="acheck"><input type="checkbox" checked={c.notificar} onChange={(e) => { setSaved(false); setC({ ...c, notificar: e.target.checked }) }} /> Notificar operadores do setor quando uma lixeira ficar crítica</label>
          <div className="aactions"><button className="abtn">SALVAR</button>{saved && <span className="aok" role="status">Configurações salvas.</span>}</div>
        </section>
      </form>
    </>
  )
}
