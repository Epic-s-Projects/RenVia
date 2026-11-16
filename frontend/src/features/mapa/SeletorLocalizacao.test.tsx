import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { erroApi, lixeiraDetalhe, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede, type RequisicaoVista } from '@/test/ambiente'
import { comMapaComTamanho, marcadores, redeDoMapa } from './ambienteMapa'
import { MapaPage } from './MapaPage'
import { SeletorLocalizacao, type AlvoLocalizacao } from './SeletorLocalizacao'

/**
 * Seletor de localização (Etapa 25). O mapa no diálogo é o Leaflet de verdade; o PATCH é SIMULADO
 * (`fetch` falso): estes testes provam o formulário e o contrato do corpo, NÃO a gravação real no banco.
 */

comMapaComTamanho()

const SEM: AlvoLocalizacao = { id: 1, codigo: 'REN-001', latitude: 0, longitude: 0 }
const COM: AlvoLocalizacao = { id: 1, codigo: 'REN-001', latitude: -22.376, longitude: -47.37 }

const dialogo = () => within(screen.getByRole('dialog'))
const campoLat = () => dialogo().getByLabelText(/^Latitude/) as HTMLInputElement
const campoLng = () => dialogo().getByLabelText(/^Longitude/) as HTMLInputElement
const salvar = () => dialogo().getByRole('button', { name: /Salvar localização/ }) as HTMLButtonElement
const digitar = (lat: string, lng: string) => {
  fireEvent.change(campoLat(), { target: { value: lat } })
  fireEvent.change(campoLng(), { target: { value: lng } })
}
const patches = (vistas: RequisicaoVista[]) => vistas.filter((v) => v.metodo === 'PATCH')
const mapaDoDialogo = () => document.querySelector<HTMLElement>('[role="dialog"] .leaflet-container')!
const pinoDeEscolha = () => document.querySelectorAll('[role="dialog"] .seletor-pino-renvia')

function abrir(alvo: AlvoLocalizacao = SEM, extras: Parameters<typeof simularRede>[0] = [], aoFechar = () => {}) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede([...extras, (r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira: lixeiraDetalhe({ id: alvo.id }) }) : undefined)])
  renderizar(<SeletorLocalizacao alvo={alvo} aoFechar={aoFechar} />, '/', { usuario: USUARIOS.admin })
  return vistas
}

describe('abrir o seletor', () => {
  it('sem localização: "Definir", campos vazios, nada a salvar ainda', () => {
    abrir(SEM)
    expect(screen.getByRole('dialog').textContent).toMatch(/Definir localização de REN-001/)
    expect(campoLat().value).toBe('')
    expect(campoLng().value).toBe('')
    expect(salvar().disabled).toBe(true)
    expect(screen.getAllByText(/Clique no mapa para escolher o ponto/).length).toBeGreaterThan(0)
    expect(dialogo().getByText('Esta lixeira ainda não tem localização cadastrada.')).toBeTruthy()
    expect(pinoDeEscolha()).toHaveLength(0)
  })

  it('já localizada: "Editar", campos com os valores atuais, marcador no lugar, e "salvar" desabilitado até mudar', () => {
    abrir(COM)
    expect(screen.getByRole('dialog').textContent).toMatch(/Editar localização de REN-001/)
    expect(campoLat().value).toBe('-22.376')
    expect(campoLng().value).toBe('-47.37')
    expect(pinoDeEscolha()).toHaveLength(1)
    expect(dialogo().getByText('É a localização que já está cadastrada.')).toBeTruthy()
    expect(salvar().disabled).toBe(true)
  })

  it('diz que nada é gravado até confirmar, e que dá para digitar as coordenadas (alternativa ao mouse)', () => {
    abrir(SEM)
    expect(screen.getByRole('dialog').textContent).toMatch(/Nada é gravado até você confirmar/)
    expect(screen.getByRole('dialog').textContent).toMatch(/digite as coordenadas/)
  })
})

describe('escolher o ponto', () => {
  it('digitar as coordenadas mostra os valores a salvar e põe o marcador no mapa', async () => {
    abrir(SEM)
    digitar('-22,376053', '-47,370109')
    expect(dialogo().getByText('Valores a salvar')).toBeTruthy()
    expect(dialogo().getByText('-22,376053, -47,370109')).toBeTruthy()
    expect(salvar().disabled).toBe(false)
    await waitFor(() => expect(pinoDeEscolha()).toHaveLength(1))
  })

  it('o CLIQUE no mapa preenche latitude e longitude (nessa ordem) e põe o marcador', async () => {
    abrir(SEM)
    // O mapa abre na referência da FHO (campus de Araras); um clique no centro do contêiner de 800 × 600 cai nela.
    fireEvent.click(mapaDoDialogo(), { clientX: 400, clientY: 300 })
    await waitFor(() => expect(campoLat().value).not.toBe(''))
    expect(Number(campoLat().value)).toBeCloseTo(-22.376053, 4)
    expect(Number(campoLng().value)).toBeCloseTo(-47.370109, 4)
    expect(campoLat().value.split('.')[1]!.length).toBeLessThanOrEqual(6)
    expect(salvar().disabled).toBe(false)
    expect(pinoDeEscolha()).toHaveLength(1)
  })

  it('um segundo clique MOVE o ponto (não acumula)', async () => {
    abrir(SEM)
    fireEvent.click(mapaDoDialogo(), { clientX: 400, clientY: 300 })
    await waitFor(() => expect(campoLat().value).not.toBe(''))
    const primeiro = campoLat().value
    fireEvent.click(mapaDoDialogo(), { clientX: 500, clientY: 200 })
    await waitFor(() => expect(campoLat().value).not.toBe(primeiro))
    expect(pinoDeEscolha()).toHaveLength(1)
  })

  it('um clique NÃO grava: só o botão "Salvar localização" grava', async () => {
    const vistas = abrir(SEM)
    fireEvent.click(mapaDoDialogo(), { clientX: 400, clientY: 300 })
    await waitFor(() => expect(campoLat().value).not.toBe(''))
    await new Promise((r) => setTimeout(r, 100))
    expect(patches(vistas)).toHaveLength(0)
  })
})

describe('validação (cortesia: o Laravel é a autoridade)', () => {
  it('o par exato (0, 0) é a sentinela: recusado, com explicação', () => {
    abrir(SEM)
    digitar('0', '0')
    expect(dialogo().getByText(/0, 0 é o valor reservado para "localização não cadastrada"/)).toBeTruthy()
    expect(salvar().disabled).toBe(true)
  })

  it('um eixo zero com o outro diferente é aceito', () => {
    abrir(SEM)
    digitar('0', '-47,4')
    expect(salvar().disabled).toBe(false)
  })

  it('mais de 6 casas é recusado (nunca arredondado em silêncio)', () => {
    abrir(SEM)
    digitar('-22,3760527', '-47,37')
    expect(dialogo().getByText(/Latitude de −90 a 90, com até 6 casas/)).toBeTruthy()
    expect(salvar().disabled).toBe(true)
  })

  it('fora das faixas: latitude até 90 e longitude até 180', () => {
    abrir(SEM)
    digitar('91', '-47')
    expect(dialogo().getByText(/Latitude de −90 a 90/)).toBeTruthy()
    digitar('-22', '181')
    expect(dialogo().getByText(/Longitude de −180 a 180/)).toBeTruthy()
    expect(salvar().disabled).toBe(true)
  })

  it('latitude e longitude são um PAR: só uma preenchida não habilita salvar', () => {
    abrir(SEM)
    fireEvent.change(campoLat(), { target: { value: '-22,37' } })
    expect(dialogo().getByText(/Longitude de −180 a 180/)).toBeTruthy()
    expect(salvar().disabled).toBe(true)
  })
})

describe('salvar e cancelar', () => {
  it('salva SÓ latitude e longitude, como NÚMEROS, no PATCH do contrato (nunca a geometria)', async () => {
    const aoFechar = vi.fn()
    const vistas = abrir(SEM, [], aoFechar)
    digitar('-22,376053', '-47,370109')
    fireEvent.click(salvar())
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())

    const [p] = patches(vistas)
    expect(patches(vistas)).toHaveLength(1)
    expect(p!.url).toBe('/api/v1/lixeiras/1')
    expect(p!.corpo).toEqual({ latitude: -22.376053, longitude: -47.370109 })
    expect(Object.keys(p!.corpo as object).sort()).toEqual(['latitude', 'longitude']) // sem altura_util_mm/zona_morta_mm: o 409 não se aplica
    expect(typeof (p!.corpo as { latitude: unknown }).latitude).toBe('number')
  })

  it('latitude e longitude NÃO são invertidas', async () => {
    const aoFechar = vi.fn()
    const vistas = abrir(SEM, [], aoFechar)
    digitar('-22.3', '-47.4')
    fireEvent.click(salvar())
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
    expect(patches(vistas)[0]!.corpo).toEqual({ latitude: -22.3, longitude: -47.4 })
  })

  it('o ponto escolhido no mapa é salvo com no máximo 6 casas', async () => {
    const aoFechar = vi.fn()
    const vistas = abrir(SEM, [], aoFechar)
    fireEvent.click(mapaDoDialogo(), { clientX: 437, clientY: 281 })
    await waitFor(() => expect(salvar().disabled).toBe(false))
    fireEvent.click(salvar())
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
    const corpo = patches(vistas)[0]!.corpo as { latitude: number; longitude: number }
    for (const n of [corpo.latitude, corpo.longitude]) expect(String(n).split('.')[1]!.length).toBeLessThanOrEqual(6)
  })

  it('CANCELAR não persiste nada', async () => {
    const aoFechar = vi.fn()
    const vistas = abrir(SEM, [], aoFechar)
    digitar('-22,376053', '-47,370109')
    fireEvent.click(dialogo().getByRole('button', { name: 'Cancelar' }))
    expect(aoFechar).toHaveBeenCalled()
    await new Promise((r) => setTimeout(r, 100))
    expect(patches(vistas)).toHaveLength(0)
  })

  it('fechar (Esc) também não persiste', async () => {
    const aoFechar = vi.fn()
    const vistas = abrir(SEM, [], aoFechar)
    digitar('-22,376053', '-47,370109')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
    expect(patches(vistas)).toHaveLength(0)
  })

  it('não envia o que já está cadastrado (sem mudança, sem PATCH)', () => {
    const vistas = abrir(COM)
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)
    expect(patches(vistas)).toHaveLength(0)
  })

  it('enquanto salva, o botão não permite um segundo envio', async () => {
    let liberar: () => void = () => {}
    const vistas = abrir(SEM, [
      (r) => (r.metodo === 'PATCH' ? new Promise<Response>((resolve) => (liberar = () => resolve(resposta(200, { lixeira: lixeiraDetalhe() })))) : undefined) as never,
    ])
    digitar('-22,3', '-47,4')
    fireEvent.click(salvar())
    expect(await dialogo().findByRole('button', { name: /Salvando/ })).toBeTruthy()
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)
    liberar()
    await waitFor(() => expect(patches(vistas)).toHaveLength(1))
  })
})

describe('erros da API (mesmos padrões das outras telas)', () => {
  const tentar = async (erro: Response) => {
    const aoFechar = vi.fn()
    abrir(SEM, [(r) => (r.metodo === 'PATCH' ? erro : undefined)], aoFechar)
    digitar('-22,376053', '-47,370109')
    fireEvent.click(salvar())
    return aoFechar
  }

  it('422: a mensagem do servidor aparece no CAMPO e o diálogo continua aberto', async () => {
    const aoFechar = await tentar(erroApi(422, 'validacao_falhou', 'Os dados enviados são inválidos.', { latitude: ['O campo latitude deve estar entre -90 e 90.'] }))
    expect(await dialogo().findByText('O campo latitude deve estar entre -90 e 90.')).toBeTruthy()
    expect(aoFechar).not.toHaveBeenCalled()
    expect(salvar().disabled).toBe(false) // dá para corrigir e tentar de novo
  })

  it('403: o papel não permite, sem erro de campo', async () => {
    const aoFechar = await tentar(erroApi(403, 'acesso_negado', 'x', { latitude: ['inválido'] }))
    expect((await dialogo().findByRole('alert')).textContent).toMatch(/Seu papel não permite esta ação/)
    expect(screen.getByRole('dialog').textContent).not.toMatch(/inválido/)
    expect(aoFechar).not.toHaveBeenCalled()
  })

  it('404: a lixeira não existe ou não é da sua organização', async () => {
    await tentar(erroApi(404, 'recurso_nao_encontrado', 'Recurso não encontrado.'))
    expect((await dialogo().findByRole('alert')).textContent).toMatch(/não existe ou não pertence à sua organização/)
  })

  it('409: orientação por código (nunca o texto cru)', async () => {
    await tentar(erroApi(409, 'geometria_com_leituras', 'mensagem do servidor'))
    expect((await dialogo().findByRole('alert')).textContent).toMatch(/geometria está bloqueada porque esta lixeira já tem leituras/)
  })

  it('falha de conexão: avisa que a operação pode não ter sido concluída', async () => {
    abrir(SEM, [() => Promise.reject(new TypeError('rede')) as never])
    digitar('-22,376053', '-47,370109')
    fireEvent.click(salvar())
    expect((await dialogo().findByRole('alert')).textContent).toMatch(/Não foi possível falar com o servidor/)
  })
})

describe('na página do mapa: a nova localização aparece sem recarregar', () => {
  comMapaComTamanho()

  it('Admin define a localização de uma lixeira e o marcador surge no mapa; o resto não muda', async () => {
    const coordenadas: Record<number, { latitude: number; longitude: number }> = { 1: { latitude: 0, longitude: 0 }, 2: { latitude: -22.4, longitude: -47.3 } }
    const lixeiras = [
      { id: 1, codigo: 'REN-001' },
      { id: 2, codigo: 'REN-002' },
    ].map((l) => ({ ...lixeiraResumoBase(), ...l }))

    document.cookie = 'XSRF-TOKEN=t; path=/'
    const vistas = redeDoMapa({
      lixeiras,
      coordenadas,
      alertas: [],
      extras: [
        (r) => {
          if (r.metodo !== 'PATCH') return undefined
          const corpo = r.corpo as { latitude: number; longitude: number }
          coordenadas[1] = { latitude: corpo.latitude, longitude: corpo.longitude } // o "servidor" grava (simulado)
          return resposta(200, { lixeira: lixeiraDetalhe({ id: 1, codigo: 'REN-001', ...coordenadas[1] }) })
        },
      ],
    })
    renderizar(<MapaPage />, '/mapa', { usuario: USUARIOS.admin })

    await waitFor(() => expect(marcadores()).toHaveLength(1)) // só a REN-002 está localizada
    fireEvent.click(screen.getByRole('radio', { name: /Sem localização/ }))
    const lista = await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    fireEvent.click(within(lista).getByRole('button', { name: /Definir localização/ }))

    const d = within(await screen.findByRole('dialog'))
    fireEvent.change(d.getByLabelText(/^Latitude/), { target: { value: '-22,376053' } })
    fireEvent.change(d.getByLabelText(/^Longitude/), { target: { value: '-47,370109' } })
    fireEvent.click(d.getByRole('button', { name: /Salvar localização/ }))

    // O PATCH do contrato, só com as coordenadas.
    await waitFor(() => expect(vistas.filter((v) => v.metodo === 'PATCH')).toHaveLength(1))
    expect(vistas.find((v) => v.metodo === 'PATCH')!.corpo).toEqual({ latitude: -22.376053, longitude: -47.370109 })

    // Sem recarregar a página: o diálogo fecha, o marcador novo aparece e a lista de "sem localização" esvazia.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    expect(marcadores().map((m) => m.title.split(' · ')[0]).sort()).toEqual(['REN-001', 'REN-002'])
    expect(await screen.findByText('Todas as lixeiras têm localização')).toBeTruthy()
    // O marcador novo veio da listagem atualizada: nenhum detalhe foi pedido, nem depois de salvar.
    expect(vistas.filter((v) => /^\/api\/v1\/lixeiras\/\d+$/.test(v.url) && v.metodo === 'GET')).toEqual([])
  })

  it('Operador NÃO tem como abrir o seletor (nenhum botão), nem pelo resumo', async () => {
    redeDoMapa({ lixeiras: [lixeiraResumoBase()], coordenadas: { 1: { latitude: 0, longitude: 0 } }, alertas: [] })
    renderizar(<MapaPage />, '/mapa', { usuario: USUARIOS.operador })
    await screen.findByRole('list', { name: 'Lixeiras sem localização' })
    expect(screen.queryByRole('button', { name: /Definir localização|Editar localização/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Ver resumo de REN-001/ }))
    await screen.findByRole('region', { name: 'Resumo de REN-001' })
    expect(screen.queryByRole('button', { name: /Definir localização|Editar localização/ })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

import { lixeiraResumo } from '@/test/fabricas'
function lixeiraResumoBase() {
  return lixeiraResumo({ id: 1, codigo: 'REN-001' })
}
