# Ruta Limpia

Aplicación web piloto para organizar la operación de servicios de transporte/limpieza: viajes, evidencias, incidencias y expedientes listos para cobranza. Está construida con React, TypeScript, Vite y Supabase.

> **Alcance actual:** el repositorio incluye un tablero operativo y una estructura inicial para WhatsApp e interpretación de documentos. No implementa emisión, timbrado ni validación fiscal de Carta Porte/CFDI. La vista de ruta es esquemática; no consulta ni muestra ubicación GPS.

## Funciones implementadas

- Inicio de sesión, creación de cuenta, recuperación de contraseña y perfil con Supabase Auth.
- Tablero con servicios, estados, avance, incidencias y montos listos para cobranza.
- Búsqueda y filtrado de servicios; alta y edición de viajes.
- Expediente por servicio con ruta, responsable, incidencias, evidencias y línea de tiempo.
- Carga de evidencia en Supabase Storage: fotos JPG/PNG/WebP y reportes PDF, hasta 10 MB por archivo.
- Validación de entrega cuando el expediente cuenta con al menos una evidencia.
- Cola de expedientes con entrega validada para revisión de cobranza.
- Zonas/sucursales para agrupar servicios y exportación de servicios a CSV.
- Pantalla de configuración de WhatsApp y registro de mensajes entrantes mediante una Edge Function.

## Stack

- React 18, TypeScript 5 y Vite 6
- Supabase: Auth, Postgres, Row Level Security, Storage y Edge Functions
- `lucide-react` para iconos

## Requisitos

- Node.js 18 o posterior (se recomienda una versión LTS vigente)
- npm
- Un proyecto de Supabase
- Supabase CLI, si vas a aplicar migraciones o desplegar Edge Functions desde la terminal

## Desarrollo local

1. Clona el repositorio e instala dependencias:

   ```bash
   git clone https://github.com/dcpracmatic-prog/ruta-limpia.git
   cd ruta-limpia
   npm ci
   ```

2. Crea un archivo `.env` en la raíz con las credenciales públicas del proyecto Supabase:

   ```dotenv
   VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co
   VITE_SUPABASE_ANON_KEY=TU_CLAVE_PUBLICA_ANON
   ```

   El cliente web necesita la URL y la clave pública `anon`/publishable. **Nunca pongas `service_role`, contraseñas ni secretos de servidor en variables `VITE_*` ni en el código del navegador.**

3. Vincula el proyecto y aplica las migraciones incluidas en `supabase/migrations/`:

   ```bash
   supabase login
   supabase link --project-ref TU_PROJECT_REF
   supabase db push
   ```

   Revisa primero las migraciones en un proyecto de desarrollo: la migración inicial incluye registros de ejemplo del piloto. Las migraciones también crean el bucket privado `service-evidence` y sus políticas de Storage.

4. Inicia el servidor local:

   ```bash
   npm run dev
   ```

   Vite mostrará la dirección local en la terminal.

## Comandos disponibles

```bash
npm run dev        # servidor local de desarrollo
npm run typecheck  # comprobación de TypeScript
npm run build      # typecheck y compilación de producción
```

El `package.json` no define un comando de pruebas automatizadas.

## WhatsApp y procesamiento de documentos

El repositorio contiene dos Supabase Edge Functions:

- `whatsapp-webhook`: recibe eventos entrantes de Meta, guarda mensajes/metadatos y trata de asociar el mensaje a un servicio si el texto menciona una unidad reconocible.
- `whatsapp-llm-proxy`: reenvía una URL de archivo a un servicio de IA configurable y guarda el resultado de extracción.

Para desplegarlas:

```bash
supabase functions deploy whatsapp-webhook
supabase functions deploy whatsapp-llm-proxy
```

La función de webhook usa `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `WHATSAPP_VERIFY_TOKEN`. El proxy de IA usa `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RENDER_LLM_ENDPOINT` y, si el proveedor lo requiere, `RENDER_LLM_API_KEY`. Configura los secretos del lado servidor, por ejemplo con `supabase secrets set`, y no los guardes en el repositorio.

La integración está incompleta: la pantalla guarda el número y muestra mensajes, pero registrar un número no completa por sí solo el alta con Meta; en el código revisado no hay envío saliente a través de la API de WhatsApp, descarga del contenido multimedia recibido ni una llamada desde la interfaz al proxy de IA. Verifica esos flujos antes de anunciar la integración como operativa.

## Estructura del repositorio

```text
src/
  components/     Pantallas y componentes de la aplicación
  lib/            Cliente Supabase, autenticación, evidencias y exportación
  types/          Tipos de dominio
supabase/
  functions/      Webhook de WhatsApp y proxy de IA
  migrations/     Esquema, políticas, Storage y tablas de soporte
```

## Seguridad y límites del piloto

- Se requiere iniciar sesión, pero las políticas actuales permiten que **cualquier usuario autenticado comparta y consulte los datos operativos**. `workspace_id` agrupa servicios en la interfaz, pero no constituye aislamiento de acceso por cliente, organización o sucursal.
- Antes de usar datos reales o desplegar para varias empresas, define políticas RLS con pertenencia verificable por usuario/organización en cada tabla y en Storage; revisa también permisos de Edge Functions.
- El webhook está configurado sin verificación JWT para aceptar solicitudes de Meta. En la implementación revisada se comprueba el token del handshake, pero no se valida la firma de los POST entrantes de Meta (`X-Hub-Signature-256`). No lo expongas a tráfico real sin añadir esa verificación y endurecer la configuración.
- La ruta dibujada es una representación visual basada en el porcentaje de avance guardado; no es telemetría, geocercas ni seguimiento en tiempo real.
- La descripción del repositorio menciona Carta Porte, pero el código revisado no contiene generación/validación de Carta Porte ni integración con SAT.

## Licencia

El repositorio incluye la licencia GNU General Public License v3.0. Consulta LICENSE para los términos completos.
