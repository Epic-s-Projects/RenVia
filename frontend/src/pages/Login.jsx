import { useState } from 'react'
import { Word } from '../components/Logo'
import { useApp } from '../App'
export default function Login() {
  const { login } = useApp()
  const [u, setU] = useState(''), [p, setP] = useState(''), [err, setErr] = useState('')
  const submit = (e) => {
    e.preventDefault()
    if (!u.trim() || !p) return setErr('Informe usuário/matrícula e senha.')
    if (!login(u, p)) setErr('Usuário/matrícula ou senha incorretos.')
  }
  return (
    <div className="login">
      <header className="lhd"><Word /></header>
      <div className="lbody">
        <section className="lquote">
          <h1>"Transformar pontos de descarte em infraestrutura conectada e orientada por dados."</h1>
          <p>Plataforma IoT para gestão inteligente de resíduos — sensores ESP32, dados em tempo real e rotas de coleta mais eficientes para o campus.</p>
        </section>
        <form className="lcard" onSubmit={submit} noValidate>
          <em>Acesso ao sistema</em><h2>Acessar o RenVia</h2>
          <p>Entre com sua matrícula ou usuário. Operadores, administradores e superadministradores usam a mesma tela.</p>
          <label htmlFor="u">Usuário ou matrícula</label><input id="u" value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" />
          <label htmlFor="p">Senha</label><input id="p" type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" />
          {err && <span className="err" role="alert">{err}</span>}
          <button className="btn purple">ENTRAR</button>
          <details className="demo"><summary>Contas de teste</summary>
            <ul><li><b>Operador:</b> 00240 / 123456</li><li><b>Administrador:</b> admin / admin123</li><li><b>Superadmin:</b> superadmin / super123</li></ul></details>
          <button type="button" className="forgot" onClick={() => setErr('Procure a coordenação para redefinir sua senha.')}>Esqueci minha senha</button>
        </form>
      </div>
    </div>
  )
}
