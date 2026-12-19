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

- `whatsapp-webhook`: recibe eventos entrantes de Meta, valida la firma `X-Hub-Signature-256` de cada POST, guarda mensajes/metadatos (sin duplicados ante reintentos de Meta) y trata de asociar el mensaje a un servicio si el texto menciona una unidad reconocible y sin ambigüedad.
- `whatsapp-llm-proxy`: recibe un `evidence_id` de un usuario autenticado, comprueba con su sesión que tiene acceso a esa evidencia, genera él mismo la URL temporal del archivo y guarda el resultado de extracción. No acepta URLs del cliente.

Para desplegarlas:

```bash
supabase functions deploy whatsapp-webhook
supabase functions deploy whatsapp-llm-proxy
```

La función de webhook usa `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WHATSAPP_VERIFY_TOKEN` y `WHATSAPP_APP_SECRET` (el App Secret de la app de Meta, con el que se valida la firma). Si falta cualquiera de los dos secretos de WhatsApp, el webhook rechaza todo el tráfico (503) en lugar de aceptar mensajes sin autenticar: configúralos **antes** de desplegar la función. El proxy de IA usa `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RENDER_LLM_ENDPOINT`, si el proveedor lo requiere `RENDER_LLM_API_KEY`, y opcionalmente `ALLOWED_ORIGIN` con el origen web autorizado para llamarlo desde el navegador. Configura los secretos del lado servidor, por ejemplo con `supabase secrets set`, y no los guardes en el repositorio.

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

- El acceso es por **membresía de zona** (`workspace_members`, migración `20261218160000_workspace_membership_and_rls.sql`): un usuario solo ve y modifica servicios, evidencias, incidencias y archivos de las zonas donde es miembro. Una cuenta recién registrada no ve nada hasta que un administrador la agrega, por ejemplo: `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ('<uuid de la zona>', '<uuid del usuario>', 'member');`. Quien crea una zona queda como su `owner`. Los permisos de borrado sobre tablas operativas están retirados para la app.
- Al aplicar esa migración, las cuentas existentes quedan como `admin` de las zonas existentes para no romper al equipo actual. **Revisa `workspace_members` justo después de aplicarla y elimina cualquier cuenta que no reconozcas.**
- El webhook está configurado sin verificación JWT porque Meta no envía JWT de Supabase; en su lugar valida la firma `X-Hub-Signature-256` de cada POST con `WHATSAPP_APP_SECRET` y rechaza el tráfico si faltan los secretos.
- Quedan límites conocidos del piloto: los clientes y la configuración de WhatsApp heredados sin `workspace_id` son visibles para cualquier miembro de alguna zona (asígnalos a una zona para aislarlos), y el rol del perfil (operaciones/cobranza/gerencia) todavía no limita acciones dentro de una zona.
- La ruta dibujada es una representación visual basada en el porcentaje de avance guardado; no es telemetría, geocercas ni seguimiento en tiempo real.
- La descripción del repositorio menciona Carta Porte, pero el código revisado no contiene generación/validación de Carta Porte ni integración con SAT.

## Licencia

El repositorio incluye la licencia GNU General Public License v3.0. Consulta LICENSE para los términos completos.

## Módulos de la visión (2026-12-18)

Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

Implementado y verificado en Supabase real (migración
`20261218210000_vision_modules.sql`):

- **Cadena de custodia**: `evidence_seals` append-only (sin UPDATE/DELETE
  para ningún rol de la app), hash SHA-256 encadenado por servicio,
  `verify_seal_chain()` y Edge Function `seal-evidence`. El webhook sella
  cada mensaje entrante asociado a un servicio. Integridad verificable;
  no se afirma validez probatoria absoluta.
- **Anti-fugas / riesgo fiscal**: `service_budgets`, `expenses`,
  `register_expense()` marca duplicado, sin evidencia o exceso de
  presupuesto y notifica a administración.
- **Cobranza autónoma**: `invoices`, `collection_notices`,
  `run_collections()` con cron diario 08:00 (America/Mexico_City) y
  escalamiento a Dirección Financiera al tercer aviso. Los avisos quedan
  en cola: el envío por WhatsApp requiere plantilla aprobada y app
  publicada; no se simula envío.
- **Cadena de frío y aduanas**: `report_temperature()` alerta e incidenta
  fuera de rango; `report_customs_event()` registra sellos/demoras y los
  sella en la cadena.
- **Operadores y extracción IA**: `operator_phones` valida remitentes en
  el webhook; la media entrante entra a `extraction_jobs` y
  `extraction-worker` la procesa contra `RENDER_LLM_ENDPOINT` (Gemma/Ollama
  propio o externo). Sin endpoint configurado marca `pending_config`.
- **Roles**: owner/admin escriben presupuestos, facturas y operadores;
  member lee. Todo acotado por membresía de zona.

Pendiente de decisión del dueño: publicar la app de Meta, conectar el
número real, elegir endpoint LLM y PAC para CFDI/Carta Porte. La operación
actual es nube oficial (Meta + Supabase), no on-premise.
- **Ajustes por empresa** (`20261218220000_workspace_settings.sql`): cada
  empresa/zona configura cobranza (activa, niveles, días entre avisos,
  crédito y penalización por defecto), riesgo fiscal y tolerancia de
  gasto, cadena de frío y rangos por defecto, sellado, extracción IA,
  validación de operador, moneda y zona horaria, desde el panel
  «Ajustes de mi empresa». Solo owner/admin escriben; las funciones de
  negocio leen los ajustes de cada empresa y no se mezclan entre empresas.
