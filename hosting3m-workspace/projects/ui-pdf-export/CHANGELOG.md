# Changelog

All notable changes to the `ui-pdf-export` library will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
> Version note: `package.json` says `0.10.0`, while this file names the first release `1.0.0`. Which one is right is pending.

### 🐛 Fixed
- Totals and footer that do not fit on the page continue on a new one; on long tables they used to be drawn below the edge (#1041).
- Amounts received as text (`"100"`) are added as numbers instead of joined, and an invalid amount throws before anything is
  downloaded (#1041).

### 🔄 Changed
- `unitPrice` is optional (the engine never read it) and `quantity` accepts `''` for header rows.
- Peer dependencies: Angular 21, plus `jspdf-autotable`, which was imported but not declared.

### ✨ Added
- `excludeFromTotal` per row: prints the row without adding it to the totals. `closingMessage`: replaces the last line of the page.
- Optional `amountPaid`: prints the amount received and the remaining balance (TOTAL NETO minus `amountPaid`) under the total.
- The closing line printed at the bottom of every page moved to `pdf-closing-message.ts`, so the hotel-erp `demo` build can
  replace it with neutral text through `fileReplacements`. Other builds keep the same text (#1229).

## [1.0.0] - 2026-02-19
### 🚀 Initial Release
First stable release of the shared PDF generation module for Hosting3M Ecosystem.
Designed to provide a standardized, domain-agnostic engine for exporting documents (Quotes, Reports, Inventories).

### ✨ Features
- **PDF Generation:** Powered by `jspdf` and `jspdf-autotable` for high-quality vector output.
- **Smart Tables:** Automated table rendering with striped themes and dynamic column sizing.
- **Financial Engine:**
    - Automatic calculation of Subtotal, Base, IVA (16%), and ISH (2%).
    - **Precision Layout:** Right-aligned financial columns and totals for professional readability.
    - Currency and Date formatting support (MXN/Locale).
- **Customizable Layout:**
    - Dynamic Company & Client headers.
    - Configurable Footer for Banking Information or Disclaimers.

### 🏗 Architecture
- **Domain Agnostic:** Decoupled from specific business logic (e.g., "Reservations" or "Rooms"). Operates on generic `PdfExportItem` concepts (Concept, Quantity, Unit Price).
- **Type Safety:** Strict contracts via `PdfExportConfig` and `PdfExportItem` interfaces to ensure data integrity.
- **Service-Based:** `PdfExportService` provided as a root singleton for easy injection across the monorepo.

### 📦 Integration
- Exposed `PdfExportService` for direct consumption by `dashboard` and future apps (e.g., `pista-hielo`).
- Validated integration with `ReservationManager` for Guest Quote generation.

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

```
---
*Built with the assistance of AI-powered development tools.*

```