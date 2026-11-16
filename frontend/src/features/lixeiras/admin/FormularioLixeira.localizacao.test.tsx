import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { leitura, lixeiraDetalhe, resposta } from '@/test/fabricas'
import { USUARIOS, renderizar, simularRede } from '@/test/ambiente'
import { comMapaComTamanho } from '@/features/mapa/ambienteMapa'
import { FormularioLixeira } from './FormularioLixeira'

/**
 * Localização na criação (Etapa 29): "Definir depois" (padrão, envia 0,0) ou "Definir agora" (painel do
 * mapa DENTRO do mesmo Dialog, que devolve a coordenada ao formulário; nada é gravado antes de "Criar
 * lixeira"). O Leaflet é o de verdade; o POST é SIMULADO (`fetch` falso): estes testes provam o formulário
 * e o contrato do corpo, não a gravação no banco.
 */

comMapaComTamanho()

const semLeituras = (extra = {}) => lixeiraDetalhe({ ultima_leitura: null, ...extra })

const dialogo = () => within(screen.getByRole('dialog'))
const campo = (rotulo: RegExp) => dialogo().getByLabelText(rotulo) as HTMLInputElement
const radio = (nome: RegExp) => dialogo().getByRole('radio', { name: nome }) as HTMLInputElement
const painel = () => document.querySelector<HTMLElement>('[data-painel="localizacao"]')
const mapa = () => document.querySelector<HTMLElement>('[role="dialog"] .leaflet-container')
// O primeiro import() do Leaflet pode demorar (transformação a frio, suíte em paralelo): folga explícita.
const abrirMapa = async () => await dialogo().findByRole('heading', { name: 'Localização da nova lixeira' }, { timeout: 10000 })
const usar = () => dialogo().getByRole('button', { name: 'Usar esta localização' }) as HTMLButtonElement
const voltar = () => dialogo().getByRole('button', { name: 'Voltar' })
const criarLixeira = () => fireEvent.click(dialogo().getByRole('button', { name: /Criar lixeira/ }))
const digitarPonto = (lat: string, lng: string) => {
  fireEvent.change(campo(/^Latitude/), { target: { value: lat } })
  fireEvent.change(campo(/^Longitude/), { target: { value: lng } })
}
const posts = (vistas: ReturnType<typeof simularRede>) => vistas.filter((v) => v.metodo === 'POST')
const requisicoesDeEscrita = (vistas: ReturnType<typeof simularRede>) => vistas.filter((v) => v.metodo !== 'GET')
const aceitarPost = (r: { metodo: string }) => (r.metodo === 'POST' ? resposta(201, { lixeira: semLeituras() }) : undefined)

function abrir(extras: Parameters<typeof simularRede>[0] = [], aoFechar: () => void = () => {}, props: { lixeira?: ReturnType<typeof semLeituras> } = {}) {
  document.cookie = 'XSRF-TOKEN=t; path=/'
  const vistas = simularRede([aceitarPost, ...extras])
  renderizar(<FormularioLixeira aberto aoFechar={aoFechar} lixeira={props.lixeira} />, '/', { usuario: USUARIOS.admin })
  return vistas
}

/** Essencial preenchido: código, descrição e modelo Pequeno. */
function preencher(modelo = 'pequeno') {
  fireEvent.change(campo(/^Código/), { target: { value: 'REN-021' } })
  fireEvent.change(campo(/^Descrição/), { target: { value: 'Pátio' } })
  fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: modelo } })
}

/** Escolhe "Definir agora", espera o mapa, digita e confirma o ponto. */
async function definirAgora(lat = '-22,376053', lng = '-47,370109') {
  fireEvent.click(radio(/Definir agora/))
  await abrirMapa()
  digitarPonto(lat, lng)
  fireEvent.click(usar())
}

afterEach(() => document.documentElement.classList.remove('dark'))

// ---------------------------------------------------------------------------------------------------
describe('Definir depois (padrão)', () => {
  it('é a opção selecionada ao abrir, e são EXATAMENTE duas opções', () => {
    abrir()
    expect(radio(/Definir depois/).checked).toBe(true)
    expect(radio(/Definir agora/).checked).toBe(false)
    expect(dialogo().getAllByRole('radio')).toHaveLength(2)
    expect(dialogo().getByText('Você pode cadastrar a lixeira agora e definir sua posição no mapa depois.')).toBeTruthy()
  })

  it('não mostra mapa nem campos de coordenadas, e explica a lista "Lixeiras sem localização"', () => {
    abrir()
    expect(mapa()).toBeNull()
    expect(painel()).toBeNull()
    expect(dialogo().queryByLabelText(/Latitude/)).toBeNull()
    expect(dialogo().queryByLabelText(/Longitude/)).toBeNull()
    expect(dialogo().getByText('Localização não definida.')).toBeTruthy()
    expect(dialogo().getByText(/Lixeiras sem localização/)).toBeTruthy()
  })

  it('a criação envia latitude 0 e longitude 0, numa única requisição, sem PATCH', async () => {
    const vistas = abrir()
    preencher()
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    const corpo = posts(vistas)[0]?.corpo as { latitude: number; longitude: number }
    expect(corpo.latitude).toBe(0)
    expect(corpo.longitude).toBe(0)
    expect(vistas.filter((v) => v.metodo === 'PATCH')).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------------------------------
describe('Definir agora', () => {
  it('abre o painel do mapa NO MESMO Dialog: um único dialog, formulário escondido, mapa montado', async () => {
    abrir()
    preencher()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    expect(screen.getAllByRole('dialog')).toHaveLength(1) // sem Dialog aninhado
    expect(document.querySelectorAll('[role="dialog"] [role="dialog"]')).toHaveLength(0)
    expect(painel()).toBeTruthy()
    expect(mapa()).toBeTruthy()
    // O formulário continua no DOM, só escondido (não desmontado).
    expect(document.querySelector<HTMLElement>('[role="dialog"] form:not([data-painel])')?.hidden).toBe(true)
    expect(dialogo().queryByRole('radio', { name: /Definir depois/ })).toBeNull() // fora da árvore de acessibilidade
    // Atribuição do OpenStreetMap e zoom continuam.
    expect(document.querySelector('.leaflet-control-attribution')?.textContent).toMatch(/OpenStreetMap/)
    expect(document.querySelector('.leaflet-control-zoom')).toBeTruthy()
  })

  it('o seletor não exige id de lixeira, e escolher o ponto NÃO cria nem altera nada', async () => {
    const vistas = abrir()
    preencher()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    digitarPonto('-22,376053', '-47,370109')
    fireEvent.click(mapa()!, { clientX: 400, clientY: 300 }) // clique no mapa também escolhe
    await waitFor(() => expect(campo(/^Latitude/).value).not.toBe('-22,376053'))
    await new Promise((r) => setTimeout(r, 100))
    expect(requisicoesDeEscrita(vistas)).toHaveLength(0)
  })

  it('o clique no mapa preenche os campos com até 6 casas e mostra os valores a usar', async () => {
    abrir()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(mapa()!, { clientX: 400, clientY: 300 })
    await waitFor(() => expect(campo(/^Latitude/).value).not.toBe(''))
    expect(campo(/^Latitude/).value.split('.')[1]!.length).toBeLessThanOrEqual(6)
    expect(dialogo().getByText('Valores a usar')).toBeTruthy()
    expect(usar().disabled).toBe(false)
  })

  it('confirmar volta ao formulário com o resumo "Localização definida" e latitude/longitude', async () => {
    abrir()
    preencher()
    await definirAgora()
    expect(painel()).toBeNull()
    expect(mapa()).toBeNull()
    expect(dialogo().getByText('Localização definida')).toBeTruthy()
    expect(dialogo().getByText('Latitude: -22,376053')).toBeTruthy()
    expect(dialogo().getByText('Longitude: -47,370109')).toBeTruthy()
    expect(radio(/Definir agora/).checked).toBe(true)
    expect(dialogo().getByRole('button', { name: 'Alterar localização' })).toBeTruthy()
  })

  it('criar envia as coordenadas confirmadas na MESMA e única requisição de criação', async () => {
    const vistas = abrir()
    preencher()
    await definirAgora()
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: -22.376053, longitude: -47.370109, codigo: 'REN-021', altura_util_mm: 260 })
    expect(requisicoesDeEscrita(vistas)).toHaveLength(1)
  })

  it('cancelar o cadastro com a localização escolhida não persiste nada', async () => {
    const aoFechar = vi.fn()
    const vistas = abrir([], aoFechar)
    preencher()
    await definirAgora()
    fireEvent.click(dialogo().getByRole('button', { name: 'Cancelar' }))
    expect(aoFechar).toHaveBeenCalledTimes(1)
    expect(requisicoesDeEscrita(vistas)).toHaveLength(0)
  })

  it('"Definir agora" sem ponto confirmado: a criação é barrada com mensagem clara (nunca vai 0,0 por engano)', async () => {
    const vistas = abrir()
    preencher()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(voltar()) // sem confirmar
    expect(dialogo().getByText(/Ponto pendente/)).toBeTruthy()
    criarLixeira()
    expect(dialogo().getByText('Escolha o ponto no mapa ou selecione “Definir depois”.')).toBeTruthy()
    expect(posts(vistas)).toHaveLength(0)
    // Escolher "Definir depois" limpa o erro e libera a criação com (0, 0).
    fireEvent.click(radio(/Definir depois/))
    expect(dialogo().queryByText('Escolha o ponto no mapa ou selecione “Definir depois”.')).toBeNull()
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: 0, longitude: 0 })
  })
})

// ---------------------------------------------------------------------------------------------------
describe('voltar do mapa preserva o formulário', () => {
  it('código, descrição, modelo, geometria personalizada, alertas, intervalo e avançadas ficam como estavam', async () => {
    abrir()
    fireEvent.change(campo(/^Código/), { target: { value: 'ABC-77' } })
    fireEvent.change(campo(/^Descrição/), { target: { value: 'Cozinha do bloco B' } })
    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'personalizado' } })
    fireEvent.change(campo(/Altura útil/), { target: { value: '310' } })
    fireEvent.change(campo(/Zona morta/), { target: { value: '25' } })
    fireEvent.change(campo(/Volume útil/), { target: { value: '18,5' } })
    fireEvent.click(dialogo().getByRole('button', { name: /Configurações avançadas/ }))
    fireEvent.change(campo(/Atenção abre em/), { target: { value: '60' } })
    fireEvent.change(campo(/Crítico abre em/), { target: { value: '85' } })
    fireEvent.change(campo(/Histerese/), { target: { value: '10' } })
    fireEvent.change(campo(/Intervalo de envio/), { target: { value: '30' } })

    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(voltar())

    expect(campo(/^Código/).value).toBe('ABC-77')
    expect(campo(/^Descrição/).value).toBe('Cozinha do bloco B')
    expect((dialogo().getByLabelText(/Modelo do recipiente/) as HTMLSelectElement).value).toBe('personalizado')
    expect(campo(/Altura útil/).value).toBe('310')
    expect(campo(/Zona morta/).value).toBe('25')
    expect(campo(/Volume útil/).value).toBe('18,5')
    expect(campo(/Atenção abre em/).value).toBe('60')
    expect(campo(/Crítico abre em/).value).toBe('85')
    expect(campo(/Histerese/).value).toBe('10')
    expect(campo(/Intervalo de envio/).value).toBe('30')
    expect(dialogo().getByRole('button', { name: /Configurações avançadas/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('as medidas personalizadas guardadas ao trocar de modelo sobrevivem a uma ida ao mapa', async () => {
    abrir()
    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'personalizado' } })
    fireEvent.change(campo(/Altura útil/), { target: { value: '310' } })
    fireEvent.change(campo(/Volume útil/), { target: { value: '18' } })
    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'grande' } })

    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(voltar())

    fireEvent.change(dialogo().getByLabelText(/Modelo do recipiente/), { target: { value: 'personalizado' } })
    expect(campo(/Altura útil/).value).toBe('310')
    expect(campo(/Volume útil/).value).toBe('18')
  })

  it('erros de validação ainda relevantes continuam na tela depois de ir ao mapa e voltar', async () => {
    abrir()
    criarLixeira() // código, descrição e modelo vazios
    expect(dialogo().getByText('Informe o código.')).toBeTruthy()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(voltar())
    expect(dialogo().getByText('Informe o código.')).toBeTruthy()
    expect(dialogo().getByText('Escolha o modelo do recipiente.')).toBeTruthy()
  })

  it('voltar SEM confirmar descarta o rascunho e não substitui a escolha anterior', async () => {
    const vistas = abrir()
    preencher()
    await definirAgora('-22,376053', '-47,370109')
    fireEvent.click(dialogo().getByRole('button', { name: 'Alterar localização' }))
    await abrirMapa()
    // O painel parte do ponto já confirmado; o rascunho novo só vale lá dentro.
    expect(campo(/^Latitude/).value).toBe('-22.376053')
    digitarPonto('10', '20')
    fireEvent.click(voltar())

    expect(dialogo().getByText('Latitude: -22,376053')).toBeTruthy()
    expect(dialogo().queryByText('Latitude: 10,000000')).toBeNull()
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: -22.376053, longitude: -47.370109 })
  })

  it('alterar e confirmar substitui o ponto', async () => {
    const vistas = abrir()
    preencher()
    await definirAgora('-22,376053', '-47,370109')
    fireEvent.click(dialogo().getByRole('button', { name: 'Alterar localização' }))
    await abrirMapa()
    digitarPonto('-23,5', '-46,6')
    fireEvent.click(usar())
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: -23.5, longitude: -46.6 })
  })

  it('voltar a "Definir depois" envia (0, 0) mesmo com um ponto guardado; "agora" de novo recupera o ponto válido', async () => {
    const vistas = abrir()
    preencher()
    await definirAgora('-22,376053', '-47,370109')

    fireEvent.click(radio(/Definir depois/))
    expect(dialogo().getByText('Localização não definida.')).toBeTruthy()
    expect(dialogo().queryByText('Latitude: -22,376053')).toBeNull() // a tela diz que vai sem localização
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: 0, longitude: 0 })
  })

  it('"Definir depois" e depois "Definir agora" de novo: o ponto confirmado volta, sem abrir o mapa nem inventar valor', async () => {
    const vistas = abrir()
    preencher()
    await definirAgora('-22,376053', '-47,370109')
    fireEvent.click(radio(/Definir depois/))
    fireEvent.click(radio(/Definir agora/))
    expect(painel()).toBeNull() // já há ponto confirmado: não reabre o mapa
    expect(dialogo().getByText('Latitude: -22,376053')).toBeTruthy()
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: -22.376053, longitude: -47.370109 })
  })
})

// ---------------------------------------------------------------------------------------------------
describe('foco, teclado e Escape (um só Dialog)', () => {
  it('ao entrar no painel o foco vai para o título', async () => {
    abrir()
    fireEvent.click(radio(/Definir agora/))
    const titulo = await abrirMapa()
    await waitFor(() => expect(document.activeElement).toBe(titulo))
  })

  it('Escape no painel SÓ sai do painel: o cadastro não fecha e o formulário está intacto', async () => {
    const aoFechar = vi.fn()
    abrir([], aoFechar)
    preencher()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    await waitFor(() => expect(painel()).toBeNull())
    expect(aoFechar).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(campo(/^Código/).value).toBe('REN-021')
  })

  it('Escape no formulário continua fechando o cadastro, como antes', () => {
    const aoFechar = vi.fn()
    abrir([], aoFechar)
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' })
    expect(aoFechar).toHaveBeenCalled()
  })

  it('clicar fora do Dialog com o painel aberto não fecha o cadastro', async () => {
    const aoFechar = vi.fn()
    abrir([], aoFechar)
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    const sobreposicao = document.querySelector('[data-slot="dialog-overlay"]')!
    fireEvent.pointerDown(sobreposicao)
    fireEvent.pointerUp(sobreposicao)
    fireEvent.click(sobreposicao)
    expect(aoFechar).not.toHaveBeenCalled()
    expect(painel()).toBeTruthy()
  })

  it('o fechamento explícito continua: o botão "Fechar" sai do cadastro inteiro, mesmo no painel', async () => {
    const aoFechar = vi.fn()
    abrir([], aoFechar)
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(dialogo().getByRole('button', { name: 'Fechar' }))
    expect(aoFechar).toHaveBeenCalledTimes(1)
  })

  it('ao voltar, o foco retorna à opção que abriu o mapa (rádio) ou ao botão (Alterar localização)', async () => {
    abrir()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    fireEvent.click(voltar())
    await waitFor(() => expect(document.activeElement).toBe(radio(/Definir agora/)))

    // Confirma um ponto, abre pelo botão "Alterar localização" e volta: o foco é o do botão.
    fireEvent.click(dialogo().getByRole('button', { name: 'Escolher no mapa' }))
    await abrirMapa()
    digitarPonto('-22,3', '-47,3')
    fireEvent.click(usar())
    await waitFor(() => expect(painel()).toBeNull())
    const alterar = dialogo().getByRole('button', { name: 'Alterar localização' })
    fireEvent.click(alterar)
    await abrirMapa()
    fireEvent.click(voltar())
    await waitFor(() => expect(document.activeElement).toBe(dialogo().getByRole('button', { name: 'Alterar localização' })))
  })

  it('o painel é operável só por teclado: campos de coordenadas, Enter confirma, botões nomeados', async () => {
    abrir()
    preencher()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    for (const c of [campo(/^Latitude/), campo(/^Longitude/)]) {
      c.focus()
      expect(document.activeElement).toBe(c)
    }
    digitarPonto('-22,3', '-47,3')
    fireEvent.submit(painel()!) // Enter num campo
    await waitFor(() => expect(painel()).toBeNull())
    expect(dialogo().getByText('Latitude: -22,300000')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------------------------------
describe('validação das coordenadas no painel (a mesma do seletor de edição)', () => {
  async function noPainel() {
    abrir()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
  }

  it('(0, 0) escolhido explicitamente é recusado: "Usar" fica desabilitado', async () => {
    await noPainel()
    digitarPonto('0', '0')
    expect(dialogo().getByText(/0, 0 é o valor reservado para "localização não cadastrada"/)).toBeTruthy()
    expect(usar().disabled).toBe(true)
  })

  it.each([
    ['latitude acima de 90', '91', '-47', /Latitude de −90 a 90/],
    ['latitude abaixo de −90', '-90,5', '-47', /Latitude de −90 a 90/],
    ['longitude acima de 180', '-22', '181', /Longitude de −180 a 180/],
    ['longitude abaixo de −180', '-22', '-180,1', /Longitude de −180 a 180/],
    ['mais de 6 casas na latitude', '-22,3760527', '-47', /Latitude de −90 a 90, com até 6 casas/],
    ['mais de 6 casas na longitude', '-22', '-47,3701091', /Longitude de −180 a 180, com até 6 casas/],
    ['latitude não numérica', 'abc', '-47', /Latitude de −90 a 90/],
    ['longitude não numérica', '-22', '4x7', /Longitude de −180 a 180/],
    ['notação científica', '1e1', '-47', /Latitude de −90 a 90/],
  ])('%s é recusado e nada é confirmado', async (_, lat, lng, mensagem) => {
    await noPainel()
    digitarPonto(lat, lng)
    expect(dialogo().getByText(mensagem)).toBeTruthy()
    expect(usar().disabled).toBe(true)
    fireEvent.submit(painel()!) // Enter não confirma par inválido
    expect(painel()).toBeTruthy()
  })

  it('latitude e longitude são um PAR: só uma preenchida não habilita "Usar"', async () => {
    await noPainel()
    fireEvent.change(campo(/^Latitude/), { target: { value: '-22,37' } })
    expect(usar().disabled).toBe(true)
    expect(dialogo().getByText(/Longitude de −180 a 180/)).toBeTruthy()
  })

  it('um eixo zero com o outro diferente é aceito (não é a sentinela), e fora da FHO também (sem restrição regional)', async () => {
    await noPainel()
    digitarPonto('0', '-47,4')
    expect(usar().disabled).toBe(false)
    digitarPonto('51,507351', '-0,127758') // Londres: o RenVia é multi-organização
    expect(usar().disabled).toBe(false)
    digitarPonto('-33,8688', '151,2093') // Sydney
    expect(usar().disabled).toBe(false)
  })

  it('não alega "latitude e longitude invertidas" quando ambos são válidos', async () => {
    await noPainel()
    digitarPonto('-47,370109', '-22,376053') // trocado, mas matematicamente válido
    expect(dialogo().queryByText(/invertid/i)).toBeNull()
    expect(usar().disabled).toBe(false)
  })

  it('coordenadas digitadas e NÃO confirmadas nunca chegam ao formulário nem ao POST', async () => {
    const vistas = abrir()
    preencher()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    digitarPonto('-22,376053', '-47,370109') // rascunho
    fireEvent.click(voltar()) // sem "Usar"
    expect(dialogo().getByText(/Ponto pendente/)).toBeTruthy()
    fireEvent.click(radio(/Definir depois/))
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
    expect(posts(vistas)[0]?.corpo).toMatchObject({ latitude: 0, longitude: 0 })
  })
})

// ---------------------------------------------------------------------------------------------------
describe('edição: continua como era', () => {
  it('não oferece "Definir depois/agora": a edição não troca a localização por aqui', () => {
    abrir([], () => {}, { lixeira: semLeituras({ latitude: -22.376053, longitude: -47.370109 }) })
    expect(dialogo().queryByRole('radio')).toBeNull()
    expect(dialogo().getByText('Localização definida:')).toBeTruthy()
    expect(dialogo().getByText(/-22,376053, -47,370109/)).toBeTruthy()
  })

  it('lixeira sem localização na edição: informa que ainda não foi definida, sem opções de cadastro', () => {
    abrir([], () => {}, { lixeira: semLeituras() })
    expect(dialogo().queryByRole('radio')).toBeNull()
    expect(dialogo().getByText('Localização não definida.')).toBeTruthy()
  })

  it.each([
    ['localizada', { latitude: -22.376053, longitude: -47.370109 }],
    ['sem localização (0, 0)', { latitude: 0, longitude: 0 }],
  ])('o PATCH não leva coordenadas quando não houve alteração (%s)', async (_, coords) => {
    const lixeira = semLeituras(coords)
    const vistas = abrir([(r) => (r.metodo === 'PATCH' ? resposta(200, { lixeira }) : undefined)], () => {}, { lixeira })
    fireEvent.change(campo(/^Descrição/), { target: { value: 'Outra descrição' } })
    fireEvent.click(dialogo().getByRole('button', { name: /Salvar alterações/ }))
    await waitFor(() => expect(vistas.some((v) => v.metodo === 'PATCH')).toBe(true))
    expect(vistas.find((v) => v.metodo === 'PATCH')?.corpo).toEqual({ descricao: 'Outra descrição' })
  })

  it('a geometria bloqueada e o 409 seguem intactos (modelo desabilitado com leituras)', () => {
    abrir([], () => {}, { lixeira: lixeiraDetalhe({ ultima_leitura: leitura({ ocupacao: 50 }) }) })
    expect((dialogo().getByLabelText(/Modelo do recipiente/) as HTMLSelectElement).disabled).toBe(true)
    expect(screen.getByRole('dialog').textContent).toMatch(/A geometria está bloqueada/)
  })
})

// ---------------------------------------------------------------------------------------------------
describe('temas e responsividade (estrutura)', () => {
  it.each([['claro', false], ['escuro', true]])('tema %s: o fluxo completo funciona e não usa cor fixa', async (_, escuro) => {
    if (escuro) document.documentElement.classList.add('dark')
    const vistas = abrir()
    preencher()
    await definirAgora()
    expect(dialogo().getByText('Localização definida')).toBeTruthy()
    expect(screen.getByRole('dialog').innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b|bg-white|text-black/)
    criarLixeira()
    await waitFor(() => expect(posts(vistas)).toHaveLength(1))
  })

  it('o painel não força largura: o conteúdo empilha em uma coluna no celular e o mapa tem altura fixa', async () => {
    abrir()
    fireEvent.click(radio(/Definir agora/))
    await abrirMapa()
    const grade = painel()!.querySelector('.grid')!
    expect(grade.className).toMatch(/md:grid-cols-/) // uma coluna abaixo de md
    expect(grade.className).not.toMatch(/(^|\s)grid-cols-/)
    expect(painel()!.querySelector('.leaflet-container')!.parentElement!.className).toMatch(/h-\[320px\].*md:h-\[400px\]/)
    expect(painel()!.innerHTML).not.toMatch(/w-\[\d{4,}px\]|min-w-\[\d{3,}px\]/) // nada que estoure 375 px
  })

  it('"Definir depois" e "Definir agora" têm rótulo, texto e estado (marcado) sem depender de cor', () => {
    abrir()
    for (const r of [radio(/Definir depois/), radio(/Definir agora/)]) {
      expect(r.type).toBe('radio')
      expect(r.name).toBe('localizacao-da-lixeira')
    }
    expect(radio(/Definir depois/).checked).toBe(true) // o estado vem do próprio controle nativo, não só da cor
  })
})
