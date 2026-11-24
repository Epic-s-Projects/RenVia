import { describe, expect, it, vi } from 'vitest'
import L from 'leaflet'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { Alerta, LixeiraResumo, Usuario } from '@/api/tipos'
import { alerta, lixeiraResumo } from '@/test/fabricas'
import { USUARIOS, renderizar } from '@/test/ambiente'
import { comMapaComTamanho, marcadores, redeDoMapa } from './ambienteMapa'
import { distanciaEmLinhaRetaM, formatarDistancia } from './distancia'
import { MapaPage } from './MapaPage'

/**
 * Ligação indicativa no mapa (Etapa 31): ponto de partida escolhido no mapa, destino prioritário ou
 * escolhido na fila, linha tracejada, distância em linha reta. Leaflet de VERDADE no jsdom, rede simulada;
 * nenhum teste toca o banco `renvia`. Nada aqui é rota: não há serviço de roteamento a simular.
 */

comMapaComTamanho()

const REN_002 = { latitude: -22.374291, longitude: -47.369176 }
const REN_003 = { latitude: -22.373554, longitude: -47.368741 }
const REN_004 = { latitude: -22.37593, longitude: -47.370786 }
const REN_008 = { latitude: -22.3735, longitude: -47.369 }
const SEM = { latitude: 0, longitude: 0 }

const codigo = (id: number) => `REN-${String(id).padStart(3, '0')}`
const resumo = (id: number, extra: Parameters<typeof lixeiraResumo>[0] = {}) => lixeiraResumo({ id, codigo: codigo(id), ...extra })
let seq = 500
const aberto = (lixeiraId: number, severidade: 'atencao' | 'critico', abertoEm = '2026-11-02T08:00:00.000Z', extra: Partial<Alerta> = {}): Alerta =>
  alerta({
    id: ++seq,
    tipo: severidade === 'critico' ? 'nivel_critico' : 'nivel_atencao',
    severidade,
    aberto_em: abertoEm,
    lixeira: { id: lixeiraId, codigo: codigo(lixeiraId), descricao: 'Pátio', origem: 'real' },
    ...extra,
  })

/** 2 e 3 estão online; 4 e 8 estão offline. UMA lista (Etapa 36): a mais prioritária é a mais cheia, a REN-002 (94 %). */
function cenario() {
  return {
    lixeiras: [
      resumo(2, { estado: 'critico', ocupacao: 94, conectividade: 'online' }),
      resumo(3, { estado: 'atencao', ocupacao: 83, conectividade: 'online' }),
      resumo(4, { estado: 'critico', ocupacao: 91, conectividade: 'offline' }),
      resumo(8, { estado: 'atencao', ocupacao: 70, conectividade: 'offline' }),
    ] as LixeiraResumo[],
    coordenadas: { 2: REN_002, 3: REN_003, 4: REN_004, 8: REN_008 } as Record<number, { latitude: number; longitude: number }>,
    alertas: [aberto(2, 'critico'), aberto(3, 'atencao'), aberto(4, 'critico'), aberto(8, 'atencao')],
  }
}

const abrir = (usuario: Usuario = USUARIOS.admin, rota = '/mapa') => renderizar(<MapaPage />, rota, { usuario })
const esperarMapa = async () => {
  await screen.findByRole('heading', { name: 'Mapa' })
  await waitFor(() => expect(marcadores().length).toBeGreaterThan(0))
}

const mapa = () => document.querySelector<HTMLElement>('.leaflet-container')!
const clicarNoMapa = (x = 400, y = 300) => fireEvent.click(mapa(), { clientX: x, clientY: y })
const painel = () => within(screen.getByRole('region', { name: 'Ligação até a lixeira' }))
const botao = (nome: RegExp | string) => painel().getByRole('button', { name: nome })
const linha = () => document.querySelector<SVGPathElement>('path.ligacao-linha')
const halo = () => document.querySelector<SVGPathElement>('path.ligacao-halo')
const realce = () => document.querySelector('path.ligacao-destino')
const origemNoMapa = () => document.querySelectorAll('.leaflet-marker-icon.pino-origem')
const fila = () => screen.getByRole('group', { name: 'Fila de prioridades' })
const entrada = (cod: string) => within(fila()).getAllByRole('listitem').filter((li) => li.hasAttribute('data-prioridade')).find((li) => li.textContent?.includes(cod))!

/** Escolhe a origem pelo mapa (modo → clique) e espera o marcador. */
async function escolherOrigem(x = 400, y = 300) {
  fireEvent.click(botao(/Selecionar ponto de partida|Alterar ponto de partida/))
  clicarNoMapa(x, y)
  await waitFor(() => expect(origemNoMapa()).toHaveLength(1))
}
/** Lê a origem mostrada no painel ("-22,376053, -47,370109") como coordenadas numéricas. */
function origemDoPainel() {
  const trecho = painel().getByText('Ponto de partida:').parentElement!
  const [lat, lng] = (trecho.textContent ?? '').match(/-?\d+,\d+/g)!.map((n) => Number(n.replace(',', '.')))
  return { latitude: lat!, longitude: lng! }
}

describe('estado inicial', () => {
  it('sem origem nem destino: nenhuma linha, nenhum marcador de origem, e o painel explica que é indicativa', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    expect(linha()).toBeNull()
    expect(origemNoMapa()).toHaveLength(0)
    expect(painel().getByText('Linha reta indicativa, não um percurso.')).toBeTruthy()
    expect(painel().getByRole('button', { name: 'Selecionar ponto de partida' })).toBeTruthy()
    // Nenhuma linha fixa entre lixeiras (nada de demonstração deixado no produto).
    expect(document.querySelectorAll('path.leaflet-interactive, path.ligacao-linha')).toHaveLength(0)
  })

  it('"Mais prioritária agora" nomeia a lixeira da fila inteira e a finalidade', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    const texto = painel().getByText(/Mais prioritária agora/).parentElement!.textContent!
    expect(texto).toContain('REN-002')
    expect(texto).toContain('94% de ocupação')
    expect(texto).not.toContain('comunicação')
  })

  it('fila vazia: o botão da mais prioritária fica desabilitado e diz por quê', async () => {
    redeDoMapa({ ...cenario(), alertas: [] })
    abrir()
    await esperarMapa()
    expect((botao(/Traçar ligação até a mais prioritária/) as HTMLButtonElement).disabled).toBe(true)
    expect(painel().getByText(/Não há pontos na fila de prioridades/)).toBeTruthy()
  })
})

describe('seleção do ponto de partida', () => {
  it('ativar o modo mostra a indicação (no mapa e no painel) e troca o botão por "Cancelar"', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    expect(screen.getAllByText(/Clique no mapa para escolher o ponto de partida/).length).toBeGreaterThan(0)
    expect(botao(/Cancelar escolha do ponto de partida/).getAttribute('aria-pressed')).toBe('true')
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(true)
  })

  it('um clique no mapa define a origem: marcador "Origem", fim do modo, coordenadas no painel', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(false)
    expect(origemNoMapa()[0]!.textContent).toContain('Origem')
    expect(botao('Alterar ponto de partida')).toBeTruthy()
    expect(origemDoPainel().latitude).toBeLessThan(0)
  })

  it('SEM o modo ativo, clicar no mapa não escolhe origem', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    clicarNoMapa()
    await new Promise((r) => setTimeout(r, 30))
    expect(origemNoMapa()).toHaveLength(0)
  })

  it('"Cancelar" sai do modo e um clique depois NÃO escolhe origem', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    fireEvent.click(botao(/Cancelar escolha do ponto de partida/))
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(false)
    clicarNoMapa()
    await new Promise((r) => setTimeout(r, 30))
    expect(origemNoMapa()).toHaveLength(0)
  })

  it('Esc cancela a escolha', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(false))
  })

  it('clicar num MARCADOR durante a escolha não define a origem (seleciona a lixeira)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    fireEvent.click(marcadores()[0]!)
    await screen.findByRole('region', { name: /Resumo de REN-/ })
    expect(origemNoMapa()).toHaveLength(0)
    // O modo continua ativo: ainda falta escolher o ponto de partida.
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(true)
  })

  it('clicar nos controles (filtros, enquadrar) não define a origem: eles ficam fora do mapa', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    fireEvent.click(screen.getByRole('button', { name: /Enquadrar pontos/ }))
    fireEvent.click(screen.getByRole('button', { name: /Zoom in|Aproximar/i }))
    expect(origemNoMapa()).toHaveLength(0)
  })

  it('ALTERNATIVA DE TECLADO: "Usar o centro do mapa" escolhe a origem sem mouse', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    fireEvent.click(screen.getByRole('button', { name: /Usar o centro do mapa/ }))
    await waitFor(() => expect(origemNoMapa()).toHaveLength(1))
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(false)
  })

  it('a origem só existe no estado: nenhuma requisição de escrita, e nada no armazenamento do navegador', async () => {
    const vistas = redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    for (const v of vistas) expect(v.metodo).toBe('GET')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
    expect(window.location.search).toBe('')
  })

  it('trocar a origem MOVE o marcador (nunca acumula dois)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem(400, 300)
    const antes = origemDoPainel()
    await escolherOrigem(500, 200)
    expect(origemNoMapa()).toHaveLength(1)
    await waitFor(() => expect(origemDoPainel()).not.toEqual(antes))
  })
})

describe('ligação até a mais prioritária', () => {
  it('desenha o tracejado roxo (halo + linha) e o realce do destino, sem fechar o modo errado', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(linha()!.getAttribute('stroke-dasharray')).toBe('10 9')
    expect(linha()!.getAttribute('stroke-width')).toBe('4')
    expect(halo()!.getAttribute('stroke-width')).toBe('9')
    expect(halo()!.getAttribute('stroke-dasharray')).toBeNull()
    expect(realce()).not.toBeNull()
  })

  it('a linha NÃO captura o ponteiro (não bloqueia cliques em marcadores)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    for (const p of [linha()!, halo()!, realce()!]) expect(p.classList.contains('leaflet-interactive')).toBe(false)
    // O marcador continua clicável.
    fireEvent.click(marcadores().find((m) => m.title.startsWith('REN-003'))!)
    expect(await screen.findByRole('region', { name: 'Resumo de REN-003' })).toBeTruthy()
  })

  it('destino prioritário = a primeira da lista (REN-002, 94 %), à frente da offline REN-004 (91 %)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(painel().getByText('Destino prioritário.')).toBeTruthy()
    expect(painel().getByText('Coleta')).toBeTruthy()
    expect(entrada('REN-002').getAttribute('data-destino')).toBe('true')
    expect(entrada('REN-004').getAttribute('data-destino')).toBeNull()
  })

  it('a distância é a de Haversine entre a origem escolhida e o destino, em metro inteiro, sem tempo nem "percurso"', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    const esperado = formatarDistancia(distanciaEmLinhaRetaM(origemDoPainel(), REN_002)!)
    expect(painel().getByText('Distância em linha reta').parentElement!.textContent).toContain(esperado)
    expect(screen.getByText(new RegExp(`${esperado} em linha reta`))).toBeTruthy() // o rótulo sobre a linha
    expect(painel().queryByText(/min\b|minutos|tempo estimado|chegada|a pé/i)).toBeNull()
    expect(painel().queryByText(/distância de percurso|percurso de caminhada/i)).toBeNull()
  })

  it('o aviso obrigatório fica visível junto às informações da ligação', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    expect(
      await painel().findByText('Ligação indicativa: esta linha mostra a direção até a lixeira, mas não representa um percurso pelas ruas ou caminhos do campus.'),
    ).toBeTruthy()
  })

  it('o painel resume a ligação: destino, finalidade, estado, ocupação, conectividade, origem dos dados e frescor', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    const p = painel()
    expect(p.getByText('Destino').parentElement!.textContent).toContain('REN-002')
    expect(p.getByText('Finalidade')).toBeTruthy()
    expect(p.getByText('Crítico')).toBeTruthy()
    expect(p.getByText('94%')).toBeTruthy()
    expect(p.getByText('Online')).toBeTruthy()
    expect(p.getByText('Real')).toBeTruthy()
    // "Recente" afirmaria o que a regra por conectividade não garante: o rótulo é "Última medição" + a idade.
    expect(p.getByText(/Última medição:/)).toBeTruthy()
    expect(p.queryByText(/Recente:/)).toBeNull()
  })

  it('SEM origem: guarda a intenção, inicia a escolha e a linha aparece quando a origem existir', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    expect(linha()).toBeNull()
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(true)
    expect(painel().getByText(/Destino: REN-002\. Clique no mapa para escolher o ponto de partida/)).toBeTruthy()
    clicarNoMapa()
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(painel().getByText('Destino prioritário.')).toBeTruthy()
  })
})

describe('destino escolhido na fila (manual)', () => {
  it('"Traçar ligação" em outro ponto muda a linha e o destino; é rotulado como escolha manual', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    const antes = linha()!.getAttribute('d')

    fireEvent.click(within(entrada('REN-003')).getByRole('button', { name: 'Traçar ligação até REN-003' }))
    await waitFor(() => expect(linha()!.getAttribute('d')).not.toBe(antes))
    expect(painel().getByText(/Escolhido na fila/)).toBeTruthy()
    expect(entrada('REN-003').getAttribute('data-destino')).toBe('true')
    expect(entrada('REN-002').getAttribute('data-destino')).toBeNull()
    expect(painel().queryByText('Destino prioritário.')).toBeNull()
  })

  it('ponto OFFLINE: o botão é o mesmo ("Traçar ligação"), a finalidade é coleta e sem aviso de offline', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    const botaoOffline = within(entrada('REN-004')).getByRole('button', { name: 'Traçar ligação até REN-004' })
    expect(botaoOffline.textContent).toContain('Traçar ligação')
    expect(botaoOffline.textContent).not.toContain('verificação')
    fireEvent.click(botaoOffline)
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(painel().getByText('Coleta')).toBeTruthy()
    expect(painel().getByText('Ocupação')).toBeTruthy()
    expect(painel().queryByText(/desatualizada/)).toBeNull() // o aviso de offline saiu
    expect(painel().getByText('91%')).toBeTruthy()
    expect(painel().queryByText('Verificação no local')).toBeNull()
  })

  it('um ponto OFFLINE mais cheio é a mais prioritária, sem separar por conectividade, e a ligação o aceita', async () => {
    const c = cenario()
    redeDoMapa({ ...c, lixeiras: [c.lixeiras[0]!, c.lixeiras[1]!, resumo(4, { estado: 'critico', ocupacao: 99, conectividade: 'offline' }), c.lixeiras[3]!] })
    abrir()
    await esperarMapa()
    const texto = painel().getByText(/Mais prioritária agora/).parentElement!.textContent!
    expect(texto).toContain('REN-004')
    expect(texto).toContain('99% de ocupação')
    expect(texto).not.toContain("sem comunicação")
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(entrada('REN-004').getAttribute('data-destino')).toBe('true')
    expect(painel().getByText('Coleta')).toBeTruthy()
  })

  it('trocar a origem atualiza a linha (o destino fica)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem(400, 300)
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    const antes = linha()!.getAttribute('d')
    await escolherOrigem(520, 220)
    await waitFor(() => expect(linha()!.getAttribute('d')).not.toBe(antes))
    expect(painel().getByText('Destino').parentElement!.textContent).toContain('REN-002')
  })

  it('lixeiras com o MESMO código em organizações diferentes não se confundem: o destino é decidido pelo id', async () => {
    const c = cenario()
    const lixeiras = [...c.lixeiras, resumo(70, { estado: 'atencao', ocupacao: 60, conectividade: 'online', codigo: 'REN-003' })]
    redeDoMapa({
      lixeiras,
      coordenadas: { ...c.coordenadas, 70: { latitude: -22.372, longitude: -47.367 } },
      alertas: [...c.alertas, aberto(70, 'atencao')],
    })
    abrir()
    await esperarMapa()
    await escolherOrigem()
    const duas = within(fila()).getAllByRole('button', { name: 'Traçar ligação até REN-003' })
    expect(duas).toHaveLength(2)
    fireEvent.click(duas[1]!) // 60 %, id 70 (a de 83 % é a primeira da fila)
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(painel().getByText('60%')).toBeTruthy()
    expect(within(fila()).getAllByRole('listitem').filter((li) => li.getAttribute('data-destino') === 'true')).toHaveLength(1)
  })
})

describe('limpar a ligação', () => {
  it('remove a linha, o halo e o realce; a origem fica disponível e a interface diz isso', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())

    fireEvent.click(botao('Limpar ligação'))
    await waitFor(() => expect(linha()).toBeNull())
    expect(halo()).toBeNull()
    expect(realce()).toBeNull()
    expect(entrada('REN-002').getAttribute('data-destino')).toBeNull()
    expect(painel().queryByRole('button', { name: 'Limpar ligação' })).toBeNull()
    // A origem permanece para um novo cálculo.
    expect(origemNoMapa()).toHaveLength(1)
    expect(botao('Alterar ponto de partida')).toBeTruthy()
  })

  it('depois de limpar, dá para traçar de novo sem escolher a origem outra vez', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    fireEvent.click(botao('Limpar ligação'))
    await waitFor(() => expect(linha()).toBeNull())
    fireEvent.click(within(entrada('REN-003')).getByRole('button', { name: 'Traçar ligação até REN-003' }))
    await waitFor(() => expect(linha()).not.toBeNull())
  })
})

describe('destino sem localização', () => {
  const semLocalizacaoNoTopo = () => {
    const c = cenario()
    // REN-005 é a mais cheia da coleta (99 %), mas não tem localização cadastrada.
    return {
      lixeiras: [...c.lixeiras, resumo(5, { estado: 'critico', ocupacao: 99, conectividade: 'online' })],
      coordenadas: { ...c.coordenadas, 5: SEM },
      alertas: [...c.alertas, aberto(5, 'critico')],
    }
  }

  it('a mais prioritária SEM localização: avisa e NÃO troca em silêncio por outra', async () => {
    redeDoMapa(semLocalizacaoNoTopo())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    expect(await painel().findByText(/REN-005: Esta lixeira não possui localização cadastrada\. Não é possível traçar a ligação\./)).toBeTruthy()
    expect(linha()).toBeNull()
    expect(painel().queryByText('Destino')).toBeNull()
    // Ela continua sendo a primeira da fila, com a posição preservada.
    expect(painel().getByText(/Mais prioritária agora/).parentElement!.textContent).toContain('REN-005')
  })

  it('o usuário pode escolher outra lixeira localizada manualmente, e a REN-005 não oferece "Traçar ligação"', async () => {
    redeDoMapa(semLocalizacaoNoTopo())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    await waitFor(() => expect(within(entrada('REN-005')).getByText('Localização não cadastrada')).toBeTruthy())
    expect(within(entrada('REN-005')).queryByRole('button', { name: /Traçar ligação/ })).toBeNull()
    fireEvent.click(within(entrada('REN-002')).getByRole('button', { name: 'Traçar ligação até REN-002' }))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(painel().queryByText(/não possui localização/)).toBeNull()
  })
})

describe('atualização dos dados com a ligação ativa', () => {
  const atualizar = () => fireEvent.click(screen.getByRole('button', { name: 'Atualizar agora' }))

  it('quando a prioridade MUDA, a ligação continua no destino anterior e deixa de se chamar "prioritário"', async () => {
    const c = cenario()
    redeDoMapa(c)
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(painel().getByText('Destino prioritário.')).toBeTruthy()
    const d = linha()!.getAttribute('d')

    // A REN-003 passa a 99 %: é a nova mais prioritária.
    c.lixeiras[1] = resumo(3, { estado: 'critico', ocupacao: 99, conectividade: 'online' })
    atualizar()
    await waitFor(() => expect(painel().getByText(/Mais prioritária agora/).parentElement!.textContent).toContain('REN-003'))
    expect(painel().queryByText('Destino prioritário.')).toBeNull()
    expect(painel().getByText(/Já não é o mais prioritário/)).toBeTruthy()
    // A linha não saltou sozinha para o novo destino.
    expect(linha()!.getAttribute('d')).toBe(d)
    expect(entrada('REN-002').getAttribute('data-destino')).toBe('true')
    // E recalcular é uma ação explícita.
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()!.getAttribute('d')).not.toBe(d))
    expect(painel().getByText('Destino prioritário.')).toBeTruthy()
  })

  it('uma escolha MANUAL continua manual depois da atualização', async () => {
    const c = cenario()
    redeDoMapa(c)
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(within(entrada('REN-003')).getByRole('button', { name: 'Traçar ligação até REN-003' }))
    await waitFor(() => expect(linha()).not.toBeNull())
    atualizar()
    await new Promise((r) => setTimeout(r, 60))
    expect(painel().getByText(/Escolhido na fila/)).toBeTruthy()
    expect(entrada('REN-003').getAttribute('data-destino')).toBe('true')
  })

  it('o destino que saiu da fila (alerta resolvido) continua desenhado, dizendo que já não está na fila', async () => {
    const c = cenario()
    redeDoMapa(c)
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    c.alertas = c.alertas.filter((a) => a.lixeira.id !== 2)
    atualizar()
    await waitFor(() => expect(painel().getByText(/Sem alerta aberto na fila no momento/)).toBeTruthy())
    expect(linha()).not.toBeNull()
  })
})

describe('enquadramento automático', () => {
  it('enquadra origem e destino quando a ligação é criada ou alterada; NÃO repete a cada atualização', async () => {
    const c = cenario()
    redeDoMapa(c)
    abrir()
    await esperarMapa()
    await escolherOrigem()
    const espiao = vi.spyOn(L.Map.prototype, 'fitBounds')

    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(espiao).toHaveBeenCalledTimes(1))
    const opcoes = espiao.mock.calls[0]![1]!
    expect(opcoes.maxZoom).toBe(18) // nunca aproxima demais quando os pontos estão perto
    expect(opcoes.padding).toEqual([56, 56])

    // Atualizações de dados (30 s) e re-renderizações não reenquadram: quem explora o mapa não é arrancado dele.
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar agora' }))
    await new Promise((r) => setTimeout(r, 80))
    expect(espiao).toHaveBeenCalledTimes(1)

    await escolherOrigem(520, 220)
    await waitFor(() => expect(espiao).toHaveBeenCalledTimes(2))
  })

  it('o usuário continua livre para arrastar e dar zoom depois do enquadramento', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    const espiao = vi.spyOn(L.Map.prototype, 'fitBounds')
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar agora' }))
    await new Promise((r) => setTimeout(r, 60))
    expect(espiao).not.toHaveBeenCalled()
  })
})

describe('marcadores, filtros e permissões', () => {
  it('os marcadores operacionais não mudam com a ligação (mesmos nós, mesmas classes de estado e origem)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    const antes = marcadores().map((m) => m.className.replace(/\s*leaflet-[\w-]+/g, '').trim()).sort()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    const depois = marcadores().map((m) => m.className.replace(/\s*leaflet-[\w-]+/g, '').trim()).sort()
    expect(depois).toEqual(antes)
    expect(marcadores()).toHaveLength(4)
  })

  it('o filtro da tela não muda qual é a mais prioritária (a escolha usa a fila inteira)', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por conectividade' }), { target: { value: 'offline' } })
    await waitFor(() => expect(marcadores()).toHaveLength(2))
    expect(painel().getByText(/Mais prioritária agora/).parentElement!.textContent).toContain('REN-002')
  })

  it('Operador também escolhe origem e traça a ligação, mas não vê nenhum controle de editar localização', async () => {
    redeDoMapa(cenario())
    abrir(USUARIOS.operador)
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(screen.queryByRole('button', { name: /Definir localização|Editar localização/ })).toBeNull()
  })

  it('Admin continua com o seletor administrativo de localização, separado da escolha de origem', async () => {
    redeDoMapa(cenario())
    abrir(USUARIOS.admin)
    await esperarMapa()
    fireEvent.click(botao('Selecionar ponto de partida'))
    fireEvent.click(marcadores()[0]!)
    fireEvent.click(await screen.findByRole('button', { name: /Editar localização/ }))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    // Abrir o editor cancela a escolha de origem: os dois modos nunca ficam ativos juntos.
    expect(mapa().classList.contains('mapa--escolhendo-origem')).toBe(false)
  })

  it('nenhuma chamada além das consultas do próprio RenVia (sem provedor de rotas, sem POST)', async () => {
    const vistas = redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    fireEvent.click(botao('Limpar ligação'))
    for (const v of vistas) {
      expect(v.metodo).toBe('GET')
      expect(v.url).toMatch(/^\/api\/v1\/(lixeiras|alertas)\?/)
    }
  })

  it('o texto da tela nunca promete rota real, melhor rota, tempo de chegada ou percurso recomendado', async () => {
    redeDoMapa(cenario())
    abrir()
    await esperarMapa()
    await escolherOrigem()
    fireEvent.click(botao(/Traçar ligação até a mais prioritária/))
    await waitFor(() => expect(linha()).not.toBeNull())
    expect(document.body.textContent).not.toMatch(/rota real|melhor rota|rota otimizada|caminho mais curto|tempo de chegada|percurso recomendado|tempo estimado|\bETA\b/i)
  })
})
