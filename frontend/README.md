# RenVia · Front-end
```
npm install
npm run dev      # http://localhost:5173
npm run build
```
Assets (logo, ícones, globo) em `src/assets`. Ícones monocromáticos usam `components/Icon.jsx` (cor via CSS).
Login (mock, valida usuário/matrícula/e-mail + senha em `src/data.js` → `SEED_USERS`):
| Perfil | Login | Senha | Entra em |
|---|---|---|---|
| Operador | 00240 | 123456 | `/` |
| Administrador | admin | admin123 | `/admin` |
| Superadmin | superadmin | super123 | `/superadmin` |

Usuários cadastrados em *Cadastrar Operador/Administrador* ficam no `localStorage` (`renvia_users`) e já conseguem entrar. Para zerar: apague `renvia_users` no navegador.
Áreas: operador (`Layout.jsx`) e admin/superadmin (`AdminLayout.jsx`, menu lateral; superadmin ganha *Administradores* e *Cadastrar Administrador*). *Meu perfil* (`pages/Perfil.jsx`) é único para os 3 perfis. Para o fundo do login, coloque uma foto do campus em `public/campus.jpg`.
Dados mockados em `src/data.js` (troque por chamadas à API/ESP32 depois). Estilos em `src/styles.css`, organizados por seção.
