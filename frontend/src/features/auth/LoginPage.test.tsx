import { describe, expect, it } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { erroApi } from '@/test/fabricas'
import { renderizar, simularRede } from '@/test/ambiente'
import { LoginPage } from './LoginPage'

/** Tela de login enxuta (ajuste final): coluna da marca só com o essencial e "Esqueceu a senha?" clicável. */
async function abrir() {
  simularRede([(r) => (r.url === '/api/v1/auth/me' ? erroApi(401, 'nao_autenticado', 'sem sessão') : undefined)])
  renderizar(<LoginPage />, '/login')
  await screen.findByLabelText('E-mail')
}

describe('LoginPage: coluna da marca minimalista', () => {
  it('mantém a marca e uma frase; sem parágrafo explicativo nem lista de funcionalidades', async () => {
    await abrir()
    expect(screen.getByRole('heading', { level: 2, name: /Cada ponto de descarte, medido e acompanhado/ })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'RenVia' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/Sensores enviam|sensor ultrassônico|com histerese|reais e simulados/)
    expect(document.querySelectorAll('aside ul, aside li')).toHaveLength(0)
  })

  it('o formulário continua com e-mail, senha e o botão Entrar', async () => {
    await abrir()
    expect(screen.getByLabelText('E-mail')).toBeTruthy()
    expect(screen.getByLabelText('Senha')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Entrar/ })).toBeTruthy()
  })
})

describe('LoginPage: "Esqueceu a senha?"', () => {
  it('é um botão com cursor de clique; a orientação só aparece ao clicar e some ao clicar de novo', async () => {
    await abrir()
    const botao = screen.getByRole('button', { name: 'Esqueceu a senha?' })
    expect(botao.className).toMatch(/cursor-pointer/)
    expect(botao.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText(/Peça uma nova senha ao administrador/)).toBeNull()

    fireEvent.click(botao)
    expect(botao.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(/Peça uma nova senha ao administrador da sua organização/)).toBeTruthy()
    expect(screen.getByText(/nem recuperação por e-mail/)).toBeTruthy()

    fireEvent.click(botao)
    expect(screen.queryByText(/Peça uma nova senha ao administrador/)).toBeNull()
  })

  it('não envia o formulário nem dispara login (type="button")', async () => {
    await abrir()
    const botao = screen.getByRole('button', { name: 'Esqueceu a senha?' })
    expect(botao.getAttribute('type')).toBe('button')
    fireEvent.click(botao)
    expect(screen.queryByText('Informe o e-mail.')).toBeNull()
  })
})
