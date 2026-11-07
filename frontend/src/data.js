export const LABEL = { ok: 'OK', atencao: 'Atenção', critico: 'Crítico', offline: 'Offline' }
export const BINS = [
  { id: 1, code: 'LX-001', name: 'Bloco A · Térreno', where: 'Bloco A', occ: 32, temp: 22, min: 4, status: 'ok' },
  { id: 2, code: 'LX-002', name: 'Bloco B · 1º andar', where: 'Bloco B', occ: 45, temp: 23, min: 5, status: 'ok' },
  { id: 3, code: 'LX-003', name: 'Biblioteca Central', where: 'Térreo, ala leste', occ: 94, temp: 31, min: 2, status: 'critico' },
  { id: 4, code: 'LX-004', name: 'Ginásio · Entrada', where: 'Entrada principal', occ: 79, temp: 26, min: 12, status: 'atencao' },
  { id: 5, code: 'LX-005', name: 'Bloco D · Refeitório', where: '1º andar', occ: 88, temp: null, min: 40, status: 'critico' },
  { id: 6, code: 'LX-006', name: 'Estacionamento Norte', where: 'Estacionamento', occ: 18, temp: 24, min: 7, status: 'ok' },
  { id: 7, code: 'LX-007', name: 'Bloco C · Lab', where: 'Bloco C', occ: 68, temp: 26, min: 3, status: 'atencao' },
  { id: 8, code: 'LX-008', name: 'Quadra Poliesportiva', where: 'Quadra', occ: 12, temp: 21, min: 9, status: 'ok' },
  { id: 9, code: 'LX-009', name: 'Auditório Central', where: 'Auditório', occ: 27, temp: 22, min: 7, status: 'ok' },
]
export const ALERTS = [
  { id: 1, bin: 3, sev: 'critico', msg: 'Ocupação acima de 90%', time: '08:02', day: 'Hoje' },
  { id: 2, bin: 5, sev: 'critico', msg: 'Ocupação acima de 85%', time: '07:41', day: 'Hoje' },
  { id: 3, bin: 5, sev: 'critico', msg: 'Sensor de temperatura sem leitura', time: '07:40', day: 'Hoje' },
  { id: 4, bin: 4, sev: 'atencao', msg: 'Ocupação em 79%', time: '07:15', day: 'Hoje' },
  { id: 5, bin: 1, sev: 'resolvido', msg: 'Lixeira esvaziada', time: '18:30', day: 'Ontem' },
  { id: 6, bin: 6, sev: 'resolvido', msg: 'Dispositivo reconectado', time: '16:05', day: 'Ontem' },
]
export const binById = (id) => BINS.find((b) => b.id === id)
export const addMin = (t, m) => {
  const [h, mm] = t.split(':').map(Number), x = h * 60 + mm + m
  return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0')
}

/* ===== Usuários e perfis (mock) =====
   Troque por chamadas à API Laravel depois. Senhas em texto puro apenas para a demonstração acadêmica. */
export const ROLES = {
  operador: { label: 'Operador de coleta', home: '/' },
  admin: { label: 'Administrador', home: '/admin' },
  superadmin: { label: 'Superadministrador', home: '/superadmin' },
}
export const SETORES = [
  { id: 'a', name: 'Bloco A', bins: 5 }, { id: 'b', name: 'Bloco B', bins: 4 }, { id: 'c', name: 'Bloco C', bins: 4 },
  { id: 'd', name: 'Bloco D', bins: 4 }, { id: 'bib', name: 'Biblioteca', bins: 3 }, { id: 'gin', name: 'Ginásio', bins: 4 },
]
export const TURNOS = { Manhã: '06h00 às 14h00', Tarde: '14h00 às 22h00', Noite: '22h00 às 06h00' }
export const FUNCOES = ['Operador de Coleta', 'Supervisor de Setor']
export const SEED_USERS = [
  { login: '00240', matricula: '00240', password: '123456', role: 'operador', name: 'Ana Silva', email: 'ana@fho.com', phone: '(19)98567-4321', setor: 'Bloco C', turno: 'Manhã', funcao: 'Operador de Coleta' },
  { login: 'admin', matricula: '00001', password: 'admin123', role: 'admin', name: 'Antero Silva', email: 'antero@fho.com', phone: '(19)99876-1200', setor: 'Todos os setores', turno: 'Manhã', funcao: 'Administrador' },
  { login: 'superadmin', matricula: '00000', password: 'super123', role: 'superadmin', name: 'Rafael Costa', email: 'rafael@fho.com', phone: '(19)99123-4567', setor: 'Todas as organizações', turno: 'Manhã', funcao: 'Superadministrador' },
  { login: '00241', matricula: '00241', password: '123456', role: 'operador', name: 'Carlos Pereira', email: 'carlos@fho.com', phone: '', setor: 'Bloco A', turno: 'Tarde', funcao: 'Operador de Coleta' },
  { login: '00242', matricula: '00242', password: '123456', role: 'operador', name: 'Marina Lopes', email: 'marina@fho.com', phone: '(19)97777-0101', setor: 'Biblioteca', turno: 'Manhã', funcao: 'Supervisor de Setor' },
  { login: '00243', matricula: '00243', password: '123456', role: 'operador', name: 'João Batista', email: 'joao@fho.com', phone: '', setor: 'Bloco D', turno: 'Noite', funcao: 'Operador de Coleta' },
]
export const initials = (n = '') => n.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
export const firstName = (n = '') => n.trim().split(/\s+/)[0] || ''
