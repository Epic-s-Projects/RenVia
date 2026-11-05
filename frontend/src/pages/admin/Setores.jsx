import { AHead } from '../../components/AdminLayout'
import Ico from '../../components/Ico'
import { useApp } from '../../App'
import { SETORES, TURNOS } from '../../data'

export default function Setores() {
  const { users } = useApp()
  return (
    <>
      <AHead title="Setores" sub="Blocos e áreas do campus, com lixeiras e equipe responsável." />
      <div className="apage agrid">
        {SETORES.map((s) => {
          const ops = users.filter((u) => u.role === 'operador' && u.setor === s.name)
          return (
            <section key={s.id} className="acard">
              <h2 className="atitle"><Ico n="building" /> {s.name}</h2>
              <p className="ameta"><Ico n="trash" size={18} /> {s.bins} lixeiras · <Ico n="users" size={18} /> {ops.length} operador{ops.length === 1 ? '' : 'es'}</p>
              <ul className="alist">
                {ops.map((o) => <li key={o.login}><span>{o.name}<small>{o.funcao}</small></span><small>{o.turno} · {TURNOS[o.turno]}</small></li>)}
                {!ops.length && <li><small>Nenhum operador neste setor.</small></li>}
              </ul>
            </section>
          )
        })}
      </div>
    </>
  )
}
