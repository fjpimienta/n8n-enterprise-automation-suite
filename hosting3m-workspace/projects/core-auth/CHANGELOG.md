# Changelog

All notable changes to the `core-auth` library will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
Changes merged after 0.0.2. `package.json` still says `0.0.2`; no new version number has been assigned yet.

### 🔒 Security
- The auth and tenant interceptors send the token and the tenant header only to allowed origins (exact origin match) (#1058).
- Requests fail closed when there is no token or no active tenant; public route exemptions are scoped per request (#1084).
- The tenant context is cleared on logout (#759).

### 🐛 Fixed
- Login maps an HTTP 200 response with `error: true` to an error (#1075).

### ✨ Added
- Opt-in offline session grace: optional `AuthEnvironmentConfig.offlineGraceMs`, `AuthService.getSessionState()`
  (`valid` | `grace` | `expired`), `getSessionScope()`, `AuthService.sessionEvents$` and `TenantService.activeTenantChanges$`.
  The session scope uses the active tenant, which must be one of `availableTenants()`; missing or malformed claims fail closed.
  No behavior change when `offlineGraceMs` is not set (#1093, #1094).
- `isAllowedOrigin` and `isExemptRoute` are exported from the public API (#1095).

### 🔧 Chore
- core-auth tests run in CI (#1076, #1086).

## [0.0.2] - 2026-08-12
### ✨ Added
- `apiUrl_upload` (optional) added to `AuthEnvironmentConfig`, so `authInterceptor` can also attach the JWT to requests aimed at the upload-file service. Added as part of hardening `upload-file` from a fully public, unauthenticated file host to a service requiring either a user JWT or the shared internal-service secret on every request (agro-erp compliance_documents work).
- `apiUrl_upload` added to the `protectedApis` array checked by `authInterceptor`.

### 🔒 Notes
- Additive, non-breaking change: `apiUrl_upload` is optional, so consuming apps that don't provide it (e.g. `hotel_app`) are unaffected and continue to compile/run without changes.
- Apps that DO need authenticated uploads (starting with `agro-erp`) must add `apiUrl_upload` to their `AUTH_ENV_CONFIG` provider value and rebuild (`ng build core-auth` + rebuild the consuming app) for the interceptor to start attaching the token to upload-file requests.

## [0.0.1] - 2026-06-04
### 🚀 Initial Release
First release of the authentication and multi-tenant management module for the Hosting3M Ecosystem[cite: 26]. 
Designed to act as a unified security bridge for applications like the Hotel App.

### ✨ Features
- **Tenant Management:** Created `CompanyContext` interface and `TenantService` for multi-company operations[cite: 27, 29].
- **UI Components:** Implemented `TenantSelectorComponent` for dynamic context switching[cite: 27].
  - *Note (2026-12-29):* the component is not in this library today; only `agro-erp` has its own (#1043).
- **Security:** Added `AuthGuard` to protect application routes[cite: 27].
- **HTTP Interception:** Shipped functional `AuthInterceptor` to automatically inject authentication tokens[cite: 27].

### 🏗 Architecture
- **Dependency Injection:** Defined `AUTH_ENV_CONFIG` and `AuthEnvironmentConfig` to pass configuration variables (`apiUrl_crud`, `apiUrl_token`, `system_id`) dynamically from the host app[cite: 29].

### 📦 Integration
- Exported all core authentication modules in `public-api.ts` making them available for external consumption[cite: 27].

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

---
*Built with the assistance of AI-powered development tools.*