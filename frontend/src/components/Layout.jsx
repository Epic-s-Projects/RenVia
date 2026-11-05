import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Logo, Word } from './Logo'
import ods from '../assets/ods9.svg'
const links = [['/mapa', 'Mapa'], ['/rota', 'Rota de Coleta'], ['/alertas', 'Alertas'], ['/lixeiras', 'Lixeiras']]
export default function Layout({ logout }) {
  const [open, setOpen] = useState(false), { pathname } = useLocation()
  useEffect(() => { setOpen(false); scrollTo(0, 0) }, [pathname])
  return (
    <>
      <header className="hd">
        <Link to="/" aria-label="RenVia, início"><Logo /></Link>
        <nav aria-label="Principal">
          <NavLink to="/" end className="pill home">Início</NavLink>
          {links.map(([to, l]) => <NavLink key={to} to={to} className="pill">{l}</NavLink>)}
        </nav>
        <button className="burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}><i /><i /><i /></button>
        {open && (
          <div className="panel">
            <NavLink to="/" end className="only-m">Início</NavLink>
            {links.map(([to, l]) => <NavLink key={to} to={to} className="only-m">{l}</NavLink>)}
            <NavLink to="/perfil">Meu perfil</NavLink>
            <button onClick={logout}>Sair</button>
          </div>
        )}
      </header>
      <main><Outlet /></main>
      <footer className="ft">
        <div className="ftgrid">
          <div><Word /><p>Transformando pontos de descarte em infraestrutura conectada e orientada por dados.</p></div>
          <ul><li>Sobre o projeto</li><li>Suporte</li><li>Política de Privacidade</li></ul>
          <div className="ods"><img src={ods} alt="ODS 9" /><p>Projeto alinhado à ODS 9 – Indústria, Inovação e Infraestrutura.</p></div>
        </div>
        <hr /><small>Projeto acadêmico de gestão inteligente de resíduos com sensores ESP32.<br />© 2026 RenVia. Todos os direitos reservados.</small>
      </footer>
    </>
  )
}
