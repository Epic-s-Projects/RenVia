import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AHead } from '../../components/AdminLayout'
import Ico from '../../components/Ico'
import { useApp } from '../../App'
import { SETORES, TURNOS, FUNCOES } from '../../data'

const Field = ({ id, label, icon, req, err, children }) => (
  <div className={'fld' + (err ? ' bad' : '')}>
    <label htmlFor={id}><Ico n={icon} size={26} />{label}{req ? ' *' : ' (opcional)'}</label>
    {children}{err && <small role="alert">{err}</small>}
  </div>
)

// Mesmo formulário do Figma. tipo="operador" (admin e superadmin) ou tipo="admin" (só superadmin)
export default function CadastrarUsuario({ tipo = 'operador' }) {
  const { addUser, base } = useApp(), nav = useNavigate(), adm = tipo === 'admin'
  const empty = { name: '', matricula: '', email: '', phone: '', setor: adm ? 'Todos os setores' : '', turno: '', funcao: adm ? 'Administrador' : '', password: '', confirm: '' }
  const [f, setF] = useState(empty), [err, setErr] = useState({}), [ok, setOk] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = (e) => {
    e.preventDefault()
    const x = {}
    if (f.name.trim().split(/\s+/).length < 2) x.name = 'Informe o nome completo.'
    if (!/^\d{3,10}$/.test(f.matricula)) x.matricula = 'Use de 3 a 10 números.'
    if (!/^\S+@\S+\.\S+$/.test(f.email)) x.email = 'E-mail inválido.'
    if (f.phone && f.phone.replace(/\D/g, '').length < 10) x.phone = 'Telefone inválido.'
    if (!f.setor) x.setor = 'Selecione o setor.'
    if (!f.turno) x.turno = 'Selecione o turno.'
    if (!f.funcao) x.funcao = 'Selecione a função.'
    if (f.password.length < 6) x.password = 'Mínimo de 6 caracteres.'
    if (f.confirm !== f.password) x.confirm = 'As senhas não conferem.'
    setErr(x); if (Object.keys(x).length) return
    const { confirm, ...data } = f
    const dup = addUser({ ...data, name: f.name.trim(), role: tipo })
    if (dup) return setErr({ matricula: dup })
    setOk(`${tipo === 'admin' ? 'Administrador' : 'Operador'} ${f.name.trim()} cadastrado(a). Já pode entrar com a matrícula ${f.matricula}.`)
    setF(empty)
  }
  return (
    <>
      <AHead back title={adm ? 'Cadastrar Administrador' : 'Cadastrar Operador'}
        sub={`Adicione ${adm ? 'um novo administrador' : 'um novo operador'} à sua organização. Preencha os dados abaixo para criar o acesso ao sistema.`} />
      <form className="apage aform" onSubmit={submit} noValidate>
        {ok && <p className="aok" role="status">{ok} <button type="button" className="alink" onClick={() => nav(base + (adm ? '/administradores' : '/operadores'))}>Ver lista</button></p>}
        <section className="acard">
          <h2 className="atitle"><Ico n="user" /> Dados Pessoais</h2>
          <div className="fgrid">
            <Field id="name" label="NOME COMPLETO" icon="id" req err={err.name}><input id="name" className="ainput" placeholder="Digite o nome completo" value={f.name} onChange={set('name')} autoComplete="off" /></Field>
            <Field id="mat" label="MATRÍCULA" icon="doc" req err={err.matricula}><input id="mat" className="ainput" inputMode="numeric" placeholder="Digite a matrícula" value={f.matricula} onChange={set('matricula')} autoComplete="off" /></Field>
            <Field id="mail" label="E-MAIL INSTITUCIONAL" icon="mail" req err={err.email}><input id="mail" className="ainput" type="email" placeholder="exemplo@fho.com" value={f.email} onChange={set('email')} autoComplete="off" /></Field>
            <Field id="tel" label="TELEFONE" icon="phone" err={err.phone}><input id="tel" className="ainput" type="tel" placeholder="(19) 90000-0000" value={f.phone} onChange={set('phone')} autoComplete="off" /></Field>
          </div>
        </section>
        <section className="acard">
          <h2 className="atitle"><Ico n="building" /> Setor e Turno</h2>
          <div className="fgrid">
            {!adm && <Field id="setor" label="SETOR / BLOCO" icon="building" req err={err.setor}>
              <select id="setor" className="ainput" value={f.setor} onChange={set('setor')}><option value="">Selecione o setor</option>{SETORES.map((s) => <option key={s.id}>{s.name}</option>)}</select></Field>}
            <Field id="turno" label="TURNO" icon="sun" req err={err.turno}>
              <select id="turno" className="ainput" value={f.turno} onChange={set('turno')}><option value="">Selecione o turno</option>{Object.entries(TURNOS).map(([t, h]) => <option key={t} value={t}>{t} ({h})</option>)}</select></Field>
            {!adm && <Field id="func" label="FUNÇÃO" icon="user" req err={err.funcao}>
              <select id="func" className="ainput" value={f.funcao} onChange={set('funcao')}><option value="">Selecione a função</option>{FUNCOES.map((s) => <option key={s}>{s}</option>)}</select></Field>}
          </div>
        </section>
        <section className="acard">
          <h2 className="atitle"><Ico n="lock" /> Acesso ao Sistema</h2>
          <div className="fgrid">
            <Field id="pw" label="SENHA" icon="lock" req err={err.password}><input id="pw" className="ainput" type="password" placeholder="Crie uma senha" value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
            <Field id="pw2" label="CONFIRMAR SENHA" icon="lock" req err={err.confirm}><input id="pw2" className="ainput" type="password" placeholder="Repita a senha" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" /></Field>
          </div>
          <div className="aactions between">
            <button type="button" className="abtn outline" onClick={() => nav(base + (adm ? '/administradores' : '/operadores'))}>CANCELAR</button>
            <button className="abtn">{adm ? 'CADASTRAR ADMINISTRADOR' : 'CADASTRAR OPERADOR'}</button>
          </div>
        </section>
      </form>
    </>
  )
}
