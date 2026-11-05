import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AHead } from '../../components/AdminLayout'
import Avatar from '../../components/Avatar'
import { useApp } from '../../App'
import { SETORES } from '../../data'

// Lista de operadores (tipo="operador") ou de administradores (tipo="admin", só superadmin)
export default function Operadores({ tipo = 'operador' }) {
  const { users, base, me, removeUser } = useApp()
  const [q, setQ] = useState(''), [setor, setSetor] = useState(''), [del, setDel] = useState(null)
  const adm = tipo === 'admin'
  const list = users.filter((u) => u.role === tipo
    && (!setor || u.setor === setor)
    && (u.name + u.matricula + u.email).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <AHead title={adm ? 'Administradores' : 'Operadores'} sub={adm ? 'Administradores com acesso à gestão da organização.' : 'Equipe de coleta cadastrada na sua organização.'} />
      <div className="apage">
        <div className="atools">
          <input className="ainput" placeholder="Buscar por nome, matrícula ou e-mail" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
          {!adm && (
            <select className="ainput" aria-label="Filtrar por setor" value={setor} onChange={(e) => setSetor(e.target.value)}>
              <option value="">Todos os setores</option>{SETORES.map((s) => <option key={s.id}>{s.name}</option>)}
            </select>
          )}
          <Link className="abtn" to={base + (adm ? '/cadastrar-administrador' : '/cadastrar-operador')}>+ Cadastrar {adm ? 'administrador' : 'operador'}</Link>
        </div>
        <div className="acard atablewrap">
          <table className="atable">
            <thead><tr><th>Nome</th><th>Matrícula</th>{!adm && <><th>Setor</th><th>Turno</th><th>Função</th></>}<th>E-mail</th><th /></tr></thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.login}>
                  <td><span className="who"><Avatar name={u.name} size="sm" />{u.name}</span></td><td>{u.matricula}</td>
                  {!adm && <><td>{u.setor}</td><td>{u.turno}</td><td>{u.funcao}</td></>}
                  <td>{u.email}</td>
                  <td>{u.login !== me.login && <button className="alink" onClick={() => setDel(u)}>Remover</button>}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan="7" className="aempty">Nenhum resultado encontrado.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {del && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setDel(null)}>
          <div className="card" onClick={(e) => e.stopPropagation()}>
            <h2>Remover usuário?</h2><p>{del.name} (matrícula {del.matricula}) perderá o acesso ao sistema.</p>
            <div className="aactions"><button className="abtn" onClick={() => { removeUser(del.login); setDel(null) }}>Remover</button><button className="abtn ghost" onClick={() => setDel(null)}>Cancelar</button></div>
          </div>
        </div>
      )}
    </>
  )
}
