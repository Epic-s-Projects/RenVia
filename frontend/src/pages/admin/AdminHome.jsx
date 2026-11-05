import { Link } from 'react-router-dom'
import { AHead } from '../../components/AdminLayout'
import Ico from '../../components/Ico'
import { useApp } from '../../App'
import { BINS, SETORES, LABEL, ALERTS, binById } from '../../data'

export default function AdminHome() {
  const { name, users, base, role } = useApp()
  const ops = users.filter((u) => u.role === 'operador'), adms = users.filter((u) => u.role === 'admin')
  const crit = BINS.filter((b) => b.occ >= 75).sort((a, b) => b.occ - a.occ)
  const stats = [
    ['Operadores', ops.length, 'users', '/operadores'],
    ...(role === 'superadmin' ? [['Administradores', adms.length, 'shield', '/administradores']] : []),
    ['Setores', SETORES.length, 'building', '/setores'],
    ['Lixeiras', SETORES.reduce((s, x) => s + x.bins, 0), 'trash', '/lixeiras'],
    ['Alertas ativos', ALERTS.filter((a) => a.sev !== 'resolvido').length, 'alert', '/alertas'],
  ]
  return (
    <>
      <AHead greeting={`Olá, ${name}!`} title="Dashboard" sub="Gerencie os operadores, setores e lixeiras da sua organização." />
      <div className="apage">
        <div className="astats">
          {stats.map(([t, v, ic, to]) => (
            <Link key={t} to={base + to} className="acard astat"><Ico n={ic} size={30} /><div><strong>{v}</strong><span>{t}</span></div></Link>
          ))}
        </div>
        <div className="acols">
          <section className="acard">
            <h2 className="atitle"><Ico n="alert" /> Lixeiras que precisam de atenção</h2>
            <ul className="alist">
              {crit.slice(0, 5).map((b) => (
                <li key={b.id}><span>{b.name}<small>{b.where}</small></span><b>{b.occ}%</b><span className={'tag ' + b.status}>{LABEL[b.status]}</span></li>
              ))}
            </ul>
          </section>
          <section className="acard">
            <h2 className="atitle"><Ico n="users" /> Operadores por setor</h2>
            <ul className="alist">
              {SETORES.map((s) => <li key={s.id}><span>{s.name}<small>{s.bins} lixeiras</small></span><b>{ops.filter((o) => o.setor === s.name).length}</b></li>)}
            </ul>
          </section>
        </div>
        <div className="aactions">
          <Link className="abtn" to={base + '/cadastrar-operador'}>Cadastrar operador</Link>
          {role === 'superadmin' && <Link className="abtn ghost" to={base + '/cadastrar-administrador'}>Cadastrar administrador</Link>}
          <Link className="abtn ghost" to={base + '/relatorios'}>Ver relatórios</Link>
        </div>
      </div>
    </>
  )
}
