import { useState } from 'react'
import { Head } from '../components/Reveal'
import { AHead } from '../components/AdminLayout'
import Avatar from '../components/Avatar'
import Ico from '../components/Ico'
import { useApp } from '../App'
import { BINS, ROLES, SETORES, TURNOS, ALERTS } from '../data'

const device = () => {
  const u = navigator.userAgent
  const b = /Edg\//.test(u) ? 'Edge' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : 'Navegador'
  const o = /Windows/.test(u) ? 'Windows' : /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iOS' : /Mac/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : ''
  return o ? `${b}, ${o}` : b
}
const lastAccess = () => {
  const t = +localStorage.getItem('renvia_login_at'); if (!t) return '—'
  const d = new Date(t), hoje = d.toDateString() === new Date().toDateString()
  return `${hoje ? 'Hoje' : d.toLocaleDateString('pt-BR')}, ${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`
}
const Row = ({ icon, label, children }) => <div className="prow"><Ico n={icon} size={26} /><span className="plabel">{label}</span><span className="pval">{children}</span></div>

// "Meu perfil": o mesmo para todos os tipos de usuário; só mudam os dados e o resumo.
export default function Perfil() {
  const { me, role, users, updateMe, route } = useApp()
  const [edit, setEdit] = useState(null), [d, setD] = useState({}), [msg, setMsg] = useState(''), [pw, setPw] = useState(null)
  const op = role === 'operador'
  const start = (k) => { setEdit(k); setD({ name: me.name, email: me.email, phone: me.phone, turno: me.turno, setor: me.setor }); setMsg('') }
  const save = (e) => {
    e.preventDefault()
    if (edit === 'dados') {
      if (d.name.trim().split(/\s+/).length < 2) return setMsg('Informe nome e sobrenome.')
      if (!/^\S+@\S+\.\S+$/.test(d.email)) return setMsg('E-mail inválido.')
      updateMe({ name: d.name.trim(), email: d.email.trim(), phone: d.phone.trim() })
    } else updateMe({ turno: d.turno })
    setEdit(null); setMsg('Alterações salvas.')
  }
  const done = route.filter((s) => s.done).length
  const summary = op
    ? [['trash', 'LIXEIRAS DO SEU SETOR', BINS.filter((b) => b.where.includes(me.setor) || b.name.includes(me.setor)).length || 10], ['calendar', 'COLETAS REALIZADAS (HOJE)', done], ['clock', 'TEMPO MÉDIO DE COLETA', '12 min'], ['pin', 'ÚLTIMA COLETA', route.filter((s) => s.done).at(-1)?.done.replace(':', 'h') || '—']]
    : [['users', 'OPERADORES', users.filter((u) => u.role === 'operador').length], ['building', 'SETORES', SETORES.length], ['trash', 'LIXEIRAS', SETORES.reduce((s, x) => s + x.bins, 0)], ['alert', 'ALERTAS ATIVOS', ALERTS.filter((a) => a.sev !== 'resolvido').length],
      ...(role === 'superadmin' ? [['shield', 'ADMINISTRADORES', users.filter((u) => u.role === 'admin').length]] : [])]
  const head = { greeting: `Olá, ${me.name.split(' ')[0]}!`, title: 'Meu Perfil', sub: 'Aqui você encontra suas informações, setor e dados de acesso.' }
  return (
    <>
      {op ? <div className="wrap"><Head kicker={head.greeting} title="MEU PERFIL" sub={head.sub} /></div> : <AHead {...head} />}
      <div className={op ? 'wrap apage pf' : 'apage pf'}>
        {msg && <p className={msg.startsWith('Alterações') ? 'aok' : 'aerr'} role="status">{msg}</p>}
        <div className="pgrid">
          <form className="acard" onSubmit={save}>
            <h2 className="atitle"><Ico n="user" /> Dados Pessoais {edit !== 'dados' ? <button type="button" className="abtn sm" onClick={() => start('dados')}>EDITAR</button> : null}</h2>
            <div className="pid"><Avatar name={me.name} size="lg" /><div><b>{me.name.toUpperCase()}</b><span>{ROLES[role].label}</span></div></div>
            {edit === 'dados' ? (
              <div className="pedit">
                <label>NOME COMPLETO<input className="ainput" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></label>
                <label>E-MAIL<input className="ainput" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} /></label>
                <label>TELEFONE<input className="ainput" type="tel" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} /></label>
                <div className="aactions"><button className="abtn sm">SALVAR</button><button type="button" className="abtn sm outline" onClick={() => setEdit(null)}>CANCELAR</button></div>
              </div>
            ) : <>
              <Row icon="id" label="MATRÍCULA">{me.matricula}</Row>
              <Row icon="mail" label="E-MAIL">{me.email}</Row>
              <Row icon="phone" label="TELEFONE">{me.phone || '—'}</Row>
            </>}
          </form>
          <form className="acard" onSubmit={save}>
            <h2 className="atitle"><Ico n="building" /> Setor e Turno {edit !== 'turno' ? <button type="button" className="abtn sm" onClick={() => start('turno')}>EDITAR</button> : null}</h2>
            <Row icon="building" label="SETOR/BLOCO">{me.setor}</Row>
            {edit === 'turno' ? (
              <div className="pedit">
                <label>TURNO<select className="ainput" value={d.turno} onChange={(e) => setD({ ...d, turno: e.target.value })}>{Object.entries(TURNOS).map(([t, h]) => <option key={t} value={t}>{t} ({h})</option>)}</select></label>
                <div className="aactions"><button className="abtn sm">SALVAR</button><button type="button" className="abtn sm outline" onClick={() => setEdit(null)}>CANCELAR</button></div>
              </div>
            ) : <Row icon="sun" label="TURNO">{me.turno}<small>{TURNOS[me.turno]}</small></Row>}
            <Row icon="user" label="FUNÇÃO">{me.funcao}</Row>
            {op && <p className="pnote">Setor e função são definidos pelo administrador.</p>}
          </form>
          <section className="acard">
            <h2 className="atitle"><Ico n="doc" /> {op ? 'Resumo da sua atuação' : role === 'admin' ? 'Resumo da organização' : 'Resumo do sistema'}</h2>
            {summary.map(([ic, l, v]) => <div key={l} className="psum"><span className="pic"><Ico n={ic} size={26} /></span><span className="plabel">{l}</span><b>{v}</b></div>)}
          </section>
          <section className="acard pwide">
            <h2 className="atitle"><Ico n="lock" /> Informações de Acesso</h2>
            <Row icon="user" label="USUÁRIO / MATRÍCULA">{me.login}</Row>
            <Row icon="lock" label="SENHA">········ <button className="alink right" onClick={() => setPw({ cur: '', nw: '', cf: '', err: '' })}>Alterar senha</button></Row>
            <Row icon="clock" label="ÚLTIMO ACESSO">{lastAccess()}</Row>
            <Row icon="laptop" label="DISPOSITIVO">{device()}</Row>
          </section>
          <aside className="phelp"><Ico n="info" size={34} /><div><b>Precisa de ajuda?</b><span>Em caso de dúvidas, entre em contato com o administrador da sua organização.</span></div></aside>
        </div>
      </div>
      {pw && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setPw(null)}>
          <form className="card pwform" onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
            e.preventDefault()
            if (pw.cur !== me.password) return setPw({ ...pw, err: 'Senha atual incorreta.' })
            if (pw.nw.length < 6) return setPw({ ...pw, err: 'A nova senha precisa de ao menos 6 caracteres.' })
            if (pw.nw !== pw.cf) return setPw({ ...pw, err: 'As senhas não conferem.' })
            updateMe({ password: pw.nw }); setPw(null); setMsg('Alterações salvas.')
          }}>
            <h2>Alterar senha</h2>
            <label>SENHA ATUAL<input className="ainput" type="password" autoComplete="current-password" value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} /></label>
            <label>NOVA SENHA<input className="ainput" type="password" autoComplete="new-password" value={pw.nw} onChange={(e) => setPw({ ...pw, nw: e.target.value })} /></label>
            <label>CONFIRMAR NOVA SENHA<input className="ainput" type="password" autoComplete="new-password" value={pw.cf} onChange={(e) => setPw({ ...pw, cf: e.target.value })} /></label>
            {pw.err && <span className="aerr" role="alert">{pw.err}</span>}
            <div className="aactions"><button className="abtn sm">SALVAR</button><button type="button" className="abtn sm outline" onClick={() => setPw(null)}>CANCELAR</button></div>
          </form>
        </div>
      )}
    </>
  )
}
