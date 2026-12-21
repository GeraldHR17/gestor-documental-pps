**English** | [Español](README.es.md)

# Muni Data

**Integrated Document Management System and Open Government and Municipal Transparency Web Portal — Municipality of Palmares**

Project for the Supervised Professional Internship (PPS) at the Universidad Nacional de Costa Rica, developed in 2026 for the Municipality of Palmares.

> The application interface, the database scripts and the technical documentation are in Spanish, because the system is used by a Costa Rican municipality.

## What it does

- **Internal dashboard** for municipal staff: document registration (PDF, Word, Excel or CSV) with metadata and versioning, publishing and unpublishing, classification under the ITSP taxonomy (Public Sector Transparency Index, with categories up to 10 levels deep), document types, departments and tags, users with roles and permissions, an audit log and reports.
- **Public transparency portal**, read-only and with no login, embedded in WordPress through iframes. Citizens can browse, view and download the published documents from there.

## Screenshots

The interface is in Spanish. All the data shown is sample data.

<table>
<tr>
<td colspan="2"><img src="docs/images/01-dashboard.png" alt="Internal dashboard with key figures, recent documents and pending publications" width="100%"><br><sub><b>Internal dashboard:</b> key figures, recent documents and items pending publication.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/02-login.png" alt="Login page with institutional accounts" width="100%"><br><sub><b>Login</b> with institutional accounts (JWT authentication).</sub></td>
<td width="50%"><img src="docs/images/03-public-portal.png" alt="Public transparency portal organized by ITSP sections" width="100%"><br><sub><b>Public transparency portal,</b> organized by ITSP sections.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/04-document-detail.png" alt="Document detail with metadata, preview and version history" width="100%"><br><sub><b>Document detail:</b> metadata, preview and version history with SHA-256 integrity.</sub></td>
<td width="50%"><img src="docs/images/05-roles-permissions.png" alt="Roles and permissions matrix" width="100%"><br><sub><b>Roles and permissions</b> matrix (RBAC).</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/06-audit-log.png" alt="Audit log of system operations" width="100%"><br><sub><b>Audit log:</b> who did what, on which record and when.</sub></td>
</tr>
</table>

## Stack

| Layer | Technology |
| --- | --- |
| Backend | NestJS 11, TypeORM, TypeScript (REST/JSON API, JWT and RBAC) |
| Frontend | Vue 3, Vite 8, Vue Router, Tailwind CSS 4, TypeScript |
| Database | MySQL 8.0 |
| Runtime | Node.js 22 or later (the frontend requires `^22.18.0` or `>=24.12.0`) |
| Development | MySQL in a container with Docker Compose |
| Production | Windows Server: Apache serves the frontend under `/munipalmares/wp-munidata/` and proxies `/api` to the backend, which runs as the NSSM service `MuniData-API`. HTTPS only. |

## Repository structure

```text
backend/            REST API with NestJS (src/, test/)
frontend/           Web app with Vue 3 and Vite (src/, public/)
base-datos/
  scripts/init/         Numbered SQL scripts 01 to 10 (schema, data, migrations)
  scripts/diagnostico/  Read-only queries to run before migrating
  respaldos/            Manual dumps in development (contents are not versioned)
despliegue/         PowerShell deployment scripts and apache/munidata.conf
documentacion/      Manuals, specifications, design and WordPress integration
docker-compose.yml  Development MySQL container
.env.example        Development environment variable template
```

## Development requirements

- Node.js 22 or later, with npm.
- Docker with Docker Compose.
- Git.

## Getting started in development

The commands are for PowerShell and are run from the repository root.

### 1. Environment variables

```powershell
Copy-Item .env.example .env
```

There is a single `.env` file, in the root. It is read by the backend
(`envFilePath: '../.env'`) and by Docker Compose (`MYSQL_*`). Edit it and:

- generate the two JWT secrets, different from each other, with the command
  included in the file itself;
- set local passwords in `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD` and
  `BD_CONTRASENA`. The last two must match.

Every variable is explained in `.env.example`. The production ones are
documented in `despliegue/.env.produccion.ejemplo`.

### 2. Database

```powershell
docker compose up -d
```

The first time the `mysql_data` volume is created, MySQL runs the scripts in
`base-datos/scripts/init/` in alphabetical order:

| Script | Content |
| --- | --- |
| `01-esquema.sql` | Tables, keys, constraints and indexes |
| `02-datos-iniciales.sql` | Roles, permissions and the role-permission matrix |
| `03-datos-itsp.sql` | Initial ITSP taxonomy |
| `04-alter-usuarios-auth.sql` | Account lockout and email verification |
| `05-tablas-sesiones-tokens.sql` | Refresh sessions and one-time tokens |
| `06-usuario-superadministrador.sql` | Seed user, for development only |
| `07-datos-catalogos-fase5.sql` | Document types |
| `08-ajuste-dependencia-y-paginas.sql` | Single department and page count |
| `09-permiso-reportes.sql` | `reportes.consultar` permission |
| `10-codigos-categorias-autogenerados.sql` | Mandatory category codes |

To recreate the database from scratch (this deletes all local data):

```powershell
docker compose down -v
docker compose up -d
```

More detail in `base-datos/scripts/README.md`.

### 3. Backend

```powershell
cd backend
npm ci
npm run start:dev
```

The API runs at `http://localhost:3000`, and `GET /salud` responds if it can
reach the database.

### 4. Frontend

In another terminal:

```powershell
Copy-Item frontend\.env.example frontend\.env.local
cd frontend
npm ci
npm run dev
```

The app runs at `http://localhost:5173`. The frontend variables
(`VITE_*`) go only in the `.env*` files of `frontend/`, because they end up
inside the code that the browser downloads.

### 5. First sign-in

In development, the `06-usuario-superadministrador.sql` script creates a seed
user with the Superadministrador role. Its access data is in that script.
The system does **not** force a password change and has no screen for it:
change it yourself with **"Forgot your password?"** on the login page. If
`SMTP_HOST` is empty, the email is not sent to any real mailbox. It goes to a
test account on Ethereal and the link to open it appears in the backend log.

That user does not exist in production: `preparar-base-datos.ps1` skips
script 06 and the first administrator is created with
`despliegue/crear-administrador.ps1`.

## Commands

Backend (`backend/`):

| Command | Purpose |
| --- | --- |
| `npm run start:dev` | Start with automatic reload |
| `npm run build` | Compile to `dist/` |
| `npm run start:prod` | Run the compiled build |
| `npm test` | Unit tests (Jest) |
| `npm run test:cov` | Tests with coverage |
| `npm run test:e2e` | End-to-end test |
| `npm run lint` | ESLint, with automatic fixes |
| `npm run format` | Prettier |
| `npm run correo:verificar` | Checks the SMTP configuration in `.env` |

Frontend (`frontend/`):

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite development server |
| `npm run build` | Type check and compile to `dist/` |
| `npm run type-check` | Type check only |
| `npm run preview` | Serve the compiled build |

## Deployment

Production does not use Docker. The scripts in `despliegue/` prepare MySQL,
build and publish the backend and the frontend, register the `MuniData-API`
service with NSSM, schedule the backups and verify the result. All of them
accept `-Simular` (dry run). The full procedure, including the Apache
configuration, restore steps and troubleshooting, is in
[`despliegue/DESPLIEGUE.md`](despliegue/DESPLIEGUE.md) (in Spanish).

## Documentation

All documentation is in Spanish:

- [Technical manual](documentacion/manual-tecnico.md)
- [User manual](documentacion/manual-usuario.md)
- [Design system](documentacion/design/DESIGN.md)
- [Portal integration with WordPress](documentacion/portal-publico/INTEGRACION-WORDPRESS.md)
- Specifications for each delivery: `documentacion/spec-*.md`

## Security

- `.env` files are not versioned (`.gitignore`). The repository only contains
  templates with fictitious values.
- Do not upload credentials, server addresses or real data.

## Author

Gerald Huertas Rodríguez — Supervised Professional Internship, Universidad
Nacional, 2026.

Public repository for portfolio purposes. The code does not have an open-source license (`UNLICENSED` in `backend/package.json`; the `"private": true` in that file only prevents publishing to npm). The credentials and access data that appear in the scripts and templates are test data.
