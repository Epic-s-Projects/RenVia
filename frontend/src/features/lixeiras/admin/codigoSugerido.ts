/**
 * Sugestão do próximo código de lixeira (Etapa 28). É SÓ uma sugestão, nunca uma reserva:
 *
 * - parte dos códigos que a lista JÁ CARREGADA mostra, sem endpoint novo e sem contar linhas (códigos
 *   somem, e a lista não diz quantos já existiram);
 * - duas pessoas cadastrando ao mesmo tempo veriam o mesmo código, e a segunda recebe o 422 de
 *   duplicidade do servidor, que continua sendo a garantia;
 * - o campo segue editável, e sem padrão reconhecível não há sugestão (devolve null).
 *
 * Padrão reconhecido: um prefixo seguido de número no FIM do código ("REN-020", "LXB-7"). Com mais de um
 * prefixo, vale o mais usado (empate: o de maior número). O próximo é o MAIOR número daquele prefixo + 1,
 * com a largura (zeros à esquerda) dos códigos existentes, pulando qualquer código que já exista.
 */
export function proximoCodigo(codigos: readonly string[]): string | null {
  const existentes = new Set(codigos.map((c) => c.trim().toUpperCase()))
  const grupos = new Map<string, { quantos: number; maior: number; largura: number }>()

  for (const codigo of codigos) {
    const achado = /^(.*?)(\d{1,15})$/.exec(codigo.trim())
    if (!achado) continue
    const prefixo = achado[1]!
    const digitos = achado[2]!
    const grupo = grupos.get(prefixo) ?? { quantos: 0, maior: -1, largura: 0 }
    grupo.quantos += 1
    grupo.maior = Math.max(grupo.maior, Number(digitos))
    grupo.largura = Math.max(grupo.largura, digitos.length)
    grupos.set(prefixo, grupo)
  }
  if (grupos.size === 0) return null

  const [prefixo, grupo] = [...grupos.entries()].sort((a, b) => b[1].quantos - a[1].quantos || b[1].maior - a[1].maior)[0]!

  for (let numero = grupo.maior + 1; numero <= grupo.maior + 1000; numero++) {
    const candidato = `${prefixo}${String(numero).padStart(grupo.largura, '0')}`
    if (candidato.length > 32) return null // limite de codigo (VARCHAR(32))
    if (!existentes.has(candidato.toUpperCase())) return candidato
  }
  return null
}
