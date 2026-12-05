# Calendario de disponibilidad para eventos

Aplicación web ligera (Node.js sin dependencias externas + SQLite integrado) para coordinar fechas de múltiples eventos:

- **`/` (Dashboard de eventos activos):** lista los eventos activos y, al hacer clic en cada uno, despliega su resumen (descripción, rango, días más votados, participantes) y acciones rápidas (*Abrir calendario*, *Copiar enlace*, *Administrar*).
- **`/evento/[uuid]` (Vista de evento):** muestra el calendario del evento, pregunta **"¿Quién eres?"**, permite marcar/quitar días disponibles dentro del rango configurado, ver el mapa de calor, los **días más votados**, el detalle por día y filtrar por participante.
- **`/admin` (Panel de administración):** protegido por contraseña (`ADMIN_PASSWORD`), permite crear nuevos eventos, editar título/descripción/rango, activar o archivar eventos del dashboard, abrir/cerrar votaciones, fijar la fecha ganadora, eliminar participantes o eventos, reiniciar votos y exportar a CSV.

## Ejecutar en local

Requiere Node.js 22+ (usa `node:sqlite` nativo; en Node 20 usa automáticamente archivo JSON en `DATA_DIR`).

```bash
cp .env.example .env
# Edita ADMIN_PASSWORD en .env
npm start
```

Abre:
- Dashboard de eventos activos: `http://localhost:3000/`
- Panel de administración: `http://localhost:3000/admin`

## Desplegar en servidor propio (`astro-prd`)

### Opción 1: Docker Compose (recomendada)

```bash
cp .env.example .env
# Edita .env con una contraseña segura en ADMIN_PASSWORD
# Si entras por HTTPS (Nginx / Caddy / Traefik), pon COOKIE_SECURE=true
docker compose up -d --build
```

Los datos se guardan de forma persistente en el volumen `calendar_data` (`/app/data/calendar.db`).

### Opción 2: Node.js directo

```bash
PORT=3000 ADMIN_PASSWORD="tu-clave-segura" DATA_DIR=/var/lib/event-calendar node src/server.js
```

## Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP |
| `ADMIN_PASSWORD` | `admin123` (solo aviso en dev) | Contraseña o PIN para `/admin` |
| `DATA_DIR` | `./data` | Carpeta donde se guarda `calendar.db` |
| `COOKIE_SECURE` | `false` | Pon `true` si el acceso es siempre por HTTPS |

## Pruebas

```bash
npm test
```
