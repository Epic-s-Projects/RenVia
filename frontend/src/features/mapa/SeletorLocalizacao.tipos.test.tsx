import { describe, expect, it } from 'vitest'
import { SeletorLocalizacao } from './SeletorLocalizacao'

/**
 * A interface de propriedades do seletor é uma UNIÃO DISCRIMINADA: os modos `edicao` e `selecao` não se
 * misturam. Quem prova é o compilador (`npm run build` roda `tsc -b`, que inclui este arquivo): cada
 * `@ts-expect-error` abaixo é uma combinação que DEVE ser erro de tipo. Se um dia deixar de ser (a união
 * afrouxar), o `tsc` reclama de um `@ts-expect-error` sem erro e a build falha.
 *
 * Esta função NUNCA é chamada: só existe para ser verificada em tempo de compilação.
 */
function _combinacoesDeTipos() {
  const alvo = { id: 1, codigo: 'REN-001', latitude: 0, longitude: 0 }
  const coords = { latitude: -22.1, longitude: -47.1 }
  const nada = () => {}

  return [
    // Válidas: edição (com ou sem `modo`) e seleção.
    <SeletorLocalizacao key="a" alvo={alvo} aoFechar={nada} />,
    <SeletorLocalizacao key="b" modo="edicao" alvo={null} aoFechar={nada} />,
    <SeletorLocalizacao key="c" modo="selecao" inicial={null} aoConfirmar={nada} aoVoltar={nada} />,
    <SeletorLocalizacao key="d" modo="selecao" inicial={coords} aoConfirmar={nada} aoVoltar={nada} />,

    // A seleção NÃO aceita id de lixeira nem callback de persistência da edição.
    // @ts-expect-error seleção não recebe `alvo` (não há lixeira)
    <SeletorLocalizacao key="e" modo="selecao" alvo={alvo} inicial={null} aoConfirmar={nada} aoVoltar={nada} />,
    // @ts-expect-error seleção não recebe `aoFechar` (callback do diálogo de edição)
    <SeletorLocalizacao key="f" modo="selecao" inicial={null} aoConfirmar={nada} aoVoltar={nada} aoFechar={nada} />,
    // @ts-expect-error seleção exige `aoConfirmar`
    <SeletorLocalizacao key="g" modo="selecao" inicial={null} aoVoltar={nada} />,
    // @ts-expect-error seleção exige `aoVoltar`
    <SeletorLocalizacao key="h" modo="selecao" inicial={null} aoConfirmar={nada} />,

    // A edição NÃO aceita os callbacks da seleção.
    // @ts-expect-error edição não recebe `aoConfirmar`
    <SeletorLocalizacao key="i" alvo={alvo} aoFechar={nada} aoConfirmar={nada} />,
    // @ts-expect-error edição não recebe `aoVoltar`
    <SeletorLocalizacao key="j" modo="edicao" alvo={alvo} aoFechar={nada} aoVoltar={nada} />,
    // @ts-expect-error edição não recebe `inicial`
    <SeletorLocalizacao key="k" alvo={alvo} aoFechar={nada} inicial={coords} />,
    // @ts-expect-error edição exige `aoFechar`
    <SeletorLocalizacao key="l" alvo={alvo} />,
  ]
}

describe('SeletorLocalizacao: tipos', () => {
  it('as combinações proibidas são verificadas pelo compilador (tsc -b)', () => {
    expect(typeof _combinacoesDeTipos).toBe('function')
  })
})
