import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Word } from './Logo'
import Ico from './Ico'
import { useApp } from '../App'
import { initials, ROLES } from '../data'

// Menu lateral inspirado no Figma. O superadmin ganha os itens de administradores.
const menu = (role) => [
  ['', 'Dashboard', 'home', true],
  ['operadores', 'Operadores', 'users'],
  ['cadastrar-operador', 'Cadastrar Operador', 'user'],
  ...(role === 'superadmin' ? [['administradores', 'Administradores', 'shield'], ['cadastrar-administrador', 'Cadastrar Administrador', 'plus']] : []),
  ['setores', 'Setores', 'building'],
  ['lixeiras', 'Lixeiras', 'trash'],
  ['alertas', 'Alertas', 'alert'],
  ['relatorios', 'Relatórios', 'chart'],
]

// Faixa de título com a foto do campus (public/campus.jpg) — igual ao Figma
export const AHead = ({ greeting, title, sub, back }) => {
  const { base } = useApp(), nav = useNavigate()
  return (
    <header className="ahead">
      {back && <button className="aback" onClick={() => nav(back === true ? -1 : base + back)}><Ico n="back" size={22} /> Voltar</button>}
      {greeting && <p className="agreet">{greeting}</p>}
      <h1>{title}</h1>
      {sub && <p className="asub">{sub}</p>}
    </header>
  )
}

export default function AdminLayout() {
  const { me, role, base, logout } = useApp(), { pathname } = useLocation()
  const [open, setOpen] = useState(false), [menuU, setMenuU] = useState(false)
  useEffect(() => { setOpen(false); setMenuU(false); scrollTo(0, 0) }, [pathname])
  const item = ([to, label, ic, end]) => (
    <NavLink key={to} to={base + (to ? '/' + to : '')} end={end || false} className="anav">
      {ic && <Ico n={ic} size={22} />}<span>{label}</span>
    </NavLink>
  )
  return (
    <div className={'adm' + (open ? ' open' : '')}>
      <aside className="aside" aria-label="Menu principal">
        <Link to={base || '/'} className="alogo" aria-label="RenVia, início"><Word /></Link>
        <nav>{menu(role).map(item)}</nav>
        <div className="abottom">{item(['configuracoes', 'Configurações', 'gear'])}</div>
      </aside>
      <div className="amain">
        <div className="atop">
          <button className="aburger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}><i /><i /><i /></button>
          <div className="aroleTag">{ROLES[role].label}</div>
          <div className="auser">
            <button className="auserbtn" aria-expanded={menuU} onClick={() => setMenuU(!menuU)}>
              <span className="avatar sm">{initials(me.name)}</span><span className="aname">{me.name.split(' ')[0].toUpperCase()}</span><Ico n="chev" size={20} />
            </button>
            {menuU && (
              <div className="panel aPanel">
                <Link to={base + '/perfil'}>Meu perfil</Link>
                <Link to={base + '/configuracoes'}>Configurações</Link>
                <button onClick={logout}>Sair</button>
              </div>
            )}
          </div>
        </div>
        <main className="acontent"><Outlet /></main>
      </div>
      {open && <div className="ascrim" onClick={() => setOpen(false)} />}
    </div>
  )
}
