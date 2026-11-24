import { describe, expect, it } from 'vitest'
import type { Papel } from '@/api/tipos'
import { destinoAposLogin, rotaPermitida } from './retorno'

const conta = (papel: Papel, id = 1, precisa_trocar_senha = false) => ({ id, papel, precisa_trocar_senha })
const de = (pathname: string, search?: string, usuarioId?: number) => ({ de: { pathname, search }, usuarioId })

describe('rotaPermitida: as telas do menu, por papel (a mesma fonte do menu)', () => {
  it.each([
    ['admin', '/lixeiras', true],
    ['admin', '/lixeiras/12', true],
    ['admin', '/alertas', true],
    ['admin', '/mapa', true],
    ['admin', '/dispositivos', true],
    ['admin', '/usuarios', true],
    ['admin', '/organizacoes', false],
    ['operador', '/lixeiras', true],
    ['operador', '/dispositivos', false],
    ['operador', '/mapa', true],
    ['operador', '/usuarios', false],
    ['operador', '/organizacoes', false],
    ['superadmin', '/organizacoes', true],
    ['superadmin', '/lixeiras', false],
    ['superadmin', '/alertas', false],
    ['superadmin', '/mapa', false],
    ['superadmin', '/usuarios', false],
  ] as const)('%s em %s → %s', (papel, rota, esperado) => {
    expect(rotaPermitida(papel, rota)).toBe(esperado)
  })

  it('/minha-senha é de qualquer papel', () => {
    for (const papel of ['superadmin', 'admin', 'operador'] as const) expect(rotaPermitida(papel, '/minha-senha')).toBe(true)
  })

  it('telas fora do menu e caminhos suspeitos nunca são destino', () => {
    for (const rota of ['/login', '/primeiro-acesso', '/', '', '/inventada', '//outro-site.com', 'https://outro-site.com/lixeiras', '/\\outro', 'lixeiras']) {
      expect(rotaPermitida('admin', rota)).toBe(false)
    }
  })

  it('o primeiro segmento é comparado inteiro: /lixeirasX não é /lixeiras', () => {
    expect(rotaPermitida('admin', '/lixeirasX')).toBe(false)
  })
})

describe('destinoAposLogin', () => {
  it('sem destino guardado: o início do papel', () => {
    expect(destinoAposLogin(conta('superadmin'), null)).toBe('/organizacoes')
    expect(destinoAposLogin(conta('admin'), undefined)).toBe('/lixeiras')
    expect(destinoAposLogin(conta('operador'), {})).toBe('/lixeiras')
  })

  it('destino permitido ao papel: é usado, com o parâmetro da URL', () => {
    expect(destinoAposLogin(conta('operador'), de('/alertas'))).toBe('/alertas')
    expect(destinoAposLogin(conta('admin'), de('/usuarios', '?busca=ana'))).toBe('/usuarios?busca=ana')
    expect(destinoAposLogin(conta('operador'), de('/lixeiras/7'))).toBe('/lixeiras/7')
  })

  it('destino que o papel NÃO abre: o início do papel', () => {
    expect(destinoAposLogin(conta('operador'), de('/usuarios'))).toBe('/lixeiras')
    expect(destinoAposLogin(conta('admin'), de('/organizacoes'))).toBe('/lixeiras')
    expect(destinoAposLogin(conta('superadmin'), de('/lixeiras'))).toBe('/organizacoes')
  })

  it('destino de uma sessão que expirou: só a MESMA conta o reutiliza', () => {
    expect(destinoAposLogin(conta('admin', 2), de('/usuarios', undefined, 2))).toBe('/usuarios')
    expect(destinoAposLogin(conta('admin', 5), de('/usuarios', undefined, 2))).toBe('/lixeiras')
  })

  it('senha temporária pendente: sempre /primeiro-acesso, qualquer que seja o destino', () => {
    expect(destinoAposLogin(conta('operador', 9, true), de('/alertas'))).toBe('/primeiro-acesso')
    expect(destinoAposLogin(conta('operador', 9, true), null)).toBe('/primeiro-acesso')
  })

  it('state vindo do histórico com formato inesperado é ignorado', () => {
    for (const estado of ['texto', 42, [], { de: 'x' }, { de: null }, { de: { pathname: 7 } }, { de: { pathname: '//x.com' } }, { de: { pathname: '/login' } }]) {
      expect(destinoAposLogin(conta('admin'), estado)).toBe('/lixeiras')
    }
  })

  it('search que não começa com "?" é descartado', () => {
    expect(destinoAposLogin(conta('admin'), de('/usuarios', 'javascript:x'))).toBe('/usuarios')
  })
})
