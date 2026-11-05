import { createContext, useContext, useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import AdminLayout from './components/AdminLayout'
import Login from './pages/Login'
import Home from './pages/Home'
import Lixeiras from './pages/Lixeiras'
import Mapa from './pages/Mapa'
import Rota from './pages/Rota'
import Alertas from './pages/Alertas'
import Perfil from './pages/Perfil'
import AdminHome from './pages/admin/AdminHome'
import Operadores from './pages/admin/Operadores'
import CadastrarUsuario from './pages/admin/CadastrarUsuario'
import Setores from './pages/admin/Setores'
import AdminLixeiras from './pages/admin/AdminLixeiras'
import AdminAlertas from './pages/admin/AdminAlertas'
import Relatorios from './pages/admin/Relatorios'
import Configuracoes from './pages/admin/Configuracoes'
import { addMin, SEED_USERS, ROLES, firstName } from './data'
const Ctx = createContext()
export const useApp = () => useContext(Ctx)
const hhmm = () => new Date().toTimeString().slice(0, 5)
const load = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb } catch { return fb } }

export default function App() {
  // Todos os usuários (seed + cadastrados pelo admin). Troque por chamadas à API depois.
  const [users, setUsers] = useState(() => load('renvia_users', SEED_USERS))
  const [session, setSession] = useState(() => localStorage.getItem('renvia_session'))
  const [started, setStarted] = useState(false)
  const [route, setRoute] = useState([
    { id: 3, done: '08:12' }, { id: 5, done: '08:24' },
    { id: 4, eta: '08:35' }, { id: 2, eta: '08:44' }, { id: 1, eta: '08:52' },
  ])
  useEffect(() => { localStorage.setItem('renvia_users', JSON.stringify(users)) }, [users])
  const me = users.find((u) => u.login === session) || null

  const login = (id, pass) => {
    const x = id.trim().toLowerCase()
    const u = users.find((u) => [u.login, u.matricula, u.email].some((v) => v && v.toLowerCase() === x))
    if (!u || u.password !== pass) return false
    localStorage.setItem('renvia_session', u.login); localStorage.setItem('renvia_login_at', Date.now()); setSession(u.login); return true
  }
  const logout = () => { localStorage.removeItem('renvia_session'); setSession(null) }
  const updateMe = (patch) => setUsers((l) => l.map((u) => (u.login === session ? { ...u, ...patch } : u)))
  const addUser = (data) => {
    if (users.some((u) => u.login === data.matricula || u.matricula === data.matricula)) return 'Já existe um usuário com essa matrícula.'
    if (users.some((u) => u.email.toLowerCase() === data.email.toLowerCase())) return 'Já existe um usuário com esse e-mail.'
    setUsers((l) => [...l, { ...data, login: data.matricula }]); return null
  }
  const removeUser = (login) => setUsers((l) => l.filter((u) => u.login !== login))

  const addToRoute = (id) => setRoute((r) => r.some((s) => s.id === id) ? r : [...r, { id, eta: addMin(r.at(-1)?.eta || hhmm(), 9) }])
  const collectNext = () => setRoute((r) => { const i = r.findIndex((s) => !s.done); return i < 0 ? r : r.map((s, k) => k === i ? { id: s.id, done: hhmm() } : s) })

  const role = me?.role
  const base = role && role !== 'operador' ? '/' + role : ''
  const name = me ? firstName(me.name) : ''
  const adminRoutes = (
    <>
      <Route index element={<AdminHome />} />
      <Route path="operadores" element={<Operadores />} />
      <Route path="cadastrar-operador" element={<CadastrarUsuario tipo="operador" />} />
      <Route path="administradores" element={role === 'superadmin' ? <Operadores tipo="admin" /> : <Navigate to={base} />} />
      <Route path="cadastrar-administrador" element={role === 'superadmin' ? <CadastrarUsuario tipo="admin" /> : <Navigate to={base} />} />
      <Route path="setores" element={<Setores />} />
      <Route path="lixeiras" element={<AdminLixeiras />} />
      <Route path="alertas" element={<AdminAlertas />} />
      <Route path="relatorios" element={<Relatorios />} />
      <Route path="configuracoes" element={<Configuracoes />} />
      <Route path="perfil" element={<Perfil />} />
    </>
  )
  return (
    <Ctx.Provider value={{ me, role, base, name, users, login, logout, updateMe, addUser, removeUser, route, started, setStarted, addToRoute, collectNext }}>
      <Routes>
        <Route path="/login" element={me ? <Navigate to={ROLES[role].home} /> : <Login />} />
        {/* Operador de coleta */}
        <Route element={!me ? <Navigate to="/login" /> : role === 'operador' ? <Layout logout={logout} /> : <Navigate to={ROLES[role].home} />}>
          <Route index element={<Home />} />
          <Route path="mapa" element={<Mapa />} />
          <Route path="rota" element={<Rota />} />
          <Route path="alertas" element={<Alertas />} />
          <Route path="lixeiras" element={<Lixeiras />} />
          <Route path="perfil" element={<Perfil />} />
        </Route>
        {/* Admin e Superadmin (mesmo layout, menus diferentes) */}
        {['admin', 'superadmin'].map((r) => (
          <Route key={r} path={'/' + r} element={!me ? <Navigate to="/login" /> : role === r ? <AdminLayout /> : <Navigate to={ROLES[role].home} />}>
            {adminRoutes}
          </Route>
        ))}
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </Ctx.Provider>
  )
}
