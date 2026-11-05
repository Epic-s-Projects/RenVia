import { AHead } from '../../components/AdminLayout'
import { useApp } from '../../App'
import { SETORES } from '../../data'

// Valores de ocupação/coleta são mockados — troque pelos dados da API
const MOCK = { a: [41, 12], b: [52, 9], c: [63, 11], d: [78, 14], bib: [85, 8], gin: [47, 7] }

export default function Relatorios() {
  const { users } = useApp()
  const rows = SETORES.map((s) => ({ setor: s.name, lixeiras: s.bins, operadores: users.filter((u) => u.role === 'operador' && u.setor === s.name).length, ocup: MOCK[s.id][0], coletas: MOCK[s.id][1] }))
  const csv = () => {
    const t = 'Setor;Lixeiras;Operadores;Ocupação média (%);Coletas hoje\n' + rows.map((r) => [r.setor, r.lixeiras, r.operadores, r.ocup, r.coletas].join(';')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv' })); a.download = 'relatorio-renvia.csv'; a.click()
  }
  return (
    <>
      <AHead title="Relatórios" sub="Resumo por setor das últimas 24 horas." />
      <div className="apage">
        <div className="aactions"><button className="abtn" onClick={csv}>Exportar CSV</button><button className="abtn ghost" onClick={() => print()}>Imprimir</button></div>
        <div className="acard atablewrap">
          <table className="atable">
            <thead><tr><th>Setor</th><th>Lixeiras</th><th>Operadores</th><th>Ocupação média</th><th>Coletas hoje</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.setor}><td>{r.setor}</td><td>{r.lixeiras}</td><td>{r.operadores}</td>
              <td><span className="abar"><i style={{ width: r.ocup + '%' }} className={r.ocup >= 75 ? 'critico' : r.ocup >= 60 ? 'atencao' : 'ok'} /></span> {r.ocup}%</td><td>{r.coletas}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </>
  )
}
