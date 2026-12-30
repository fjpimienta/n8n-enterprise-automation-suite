# MCP Server Hotel Architecture

## 🧜‍♂️ Diagrama de Arquitectura
```mermaid
graph TD
    A[MCP Server] -->|"Web UI"| B[Web UI]
    A -->|"WhatsApp"| C[WhatsApp Client]
    A -->|"Base de Datos"| D[Postgres Database]
    A -->|"LLM"| E[OpenAI]
    A -->|"Buscador"| F[Search Tool]
```

## 🧠 Protocolo MCP
El servidor expone las siguientes herramientas:
- **Query Available**: Consulta habitaciones disponibles.
- **Query Rooms**: Agrupa habitaciones por tipo y precio.
- **Query Reservation By Name**: Busca reservas por nombre de huésped.
- **Query Available By Room**: Verifica disponibilidad de una habitación específica.
- **Get Inspection Issues**: Obtiene reportes de inspección de habitaciones.

## 🔌 Mapa de Dependencias
- **LLM Utilizado**: OpenAI (gpt-4o-mini)
- **Base de Datos**: Postgres

## 📖 Interface de API
El cliente debe enviar el siguiente JSON para activar el servidor:
```json
{ "messages": [...], "action": "chat" }
```

## 🚀 Instalación
Para configurar el Webhook del Servidor:
1. Asegúrate de que el servidor esté corriendo.
2. Configura el Webhook en el cliente para apuntar a `https://n8n.hosting3m.com/mcp/v3/hotel-management`.

## ⚠️ Estado y límites (2026-12-29)

- **Autenticación:** en producción el disparador exige Bearer Auth (comprobado por el dueño en n8n el 2026-12-28). El export del repositorio **no la incluye**: no lo importes
  encima del de producción y, en una instalación nueva, configúrala antes de publicar.
- **`Query Available` y `Query Rooms` no reciben fechas:** solo ven habitaciones libres y limpias en este momento. Para disponibilidad por fechas, la regla correcta es la del
  [motor público de reservas](../../08-public-booking-engine/v4/README.md).
- Las consultas no filtran por empresa. ⛔ No lo uses con más de un hotel sin agregar ese filtro.
- `v3-mcp.json` y `v3_MCP_Server_Hotel.json` son dos exports del mismo servidor, con los mismos nodos. No aparece entre los workflows activos leídos
  en producción el 2026-12-29. Antes de usarlo, descarga el de n8n y compáralo.
- Los archivos `*pista*` pertenecen a PistaHielo (legacy, fuera de uso).
