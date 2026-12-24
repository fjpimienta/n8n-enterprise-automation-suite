# Jornada: legal facts behind the copy

Single reference for every legal statement about the electronic work-hours register on the site (`data/jornada.ts`,
`data/articles/registro-jornada-2027.ts`) and in the social campaign (`workflows/04-omnichannel-social/campaigns/jornada-2026/posts.json`).
Checked on 2026-12-18 against the sources below. This is a summary for writing copy, not legal advice; when a source changes, update this file
first and then the copy, the article `dateModified` and the sitemap `lastmod`.

## Sources

- Decree reforming the Ley Federal del Trabajo (LFT), Diario Oficial de la Federación (DOF), 1 May 2026: adds article 132, fraction XXXIV, and the
  gradual reduction of the weekly working time (second transitory article).
- STPS general provisions on the electronic register of the working day ("Disposiciones de carácter general"), signed 8 Dec 2026 and published
  in the DOF in December 2026.

## What the copy may say

| Topic | Fact |
|---|---|
| Obligation | Art. 132 fr. XXXIV LFT: register electronically the working day of each worker (start and end) and give it to the authority on request. |
| Entry into force | The STPS provisions take effect on **1 Jan 2027**, but the register is **phased by company size** (second transitory). |
| Large (251+ workers) | Mandatory from **1 May 2027**. |
| Medium (51 to 250) | Mandatory from **1 Jan 2029**. |
| Small (11 to 50) | Mandatory from **1 Jan 2030**. |
| Micro (1 to 10) | **Exempt**, counted by **workplace** ("centros de trabajo"), not by company: never tell a company with several branches that it is exempt. |
| Other exemptions (fifth provision) | Special LFT jobs (ships, aircrews, railways, road transport, public-service maneuvers, professional athletes, artists, home work, domestic workers, family industry); mining in prospection and preparation; offshore platforms; commercial and insurance agents, sellers, travelers and promoters working away from the employer's premises. Trust staff and management positions do not register electronically when they organize their own working time; the job title alone is not enough (reading of two secondary sources checked on 2026-12-24, [ContadorMx](https://contadormx.com/registro-electronico-jornada-laboral-2027/) and [Lex](https://lex.com.mx/articulo/disposiciones-registro-electronico-jornada-stps/); the DOF text was not re-read). Exempt employers may adopt a system voluntarily. The exemption covers only the electronic register, not the working-time limits. |
| Weekly limit | Applies to **all** employers regardless of size: 48 h in 2026, **46 h from 1 Jan 2027**, 44 h 2028, 42 h 2029, 40 h 2030 (each 1 January). |
| System requirements (seventh provision) | Automatic date and time, individual identification, records that cannot be deleted or tampered with (traceability), personal-data protection, export in JSON or CSV and in PDF, and an alternative register when the connection or power fails. |
| Record contents | Date, start and end, ordinary hours, overtime, incidents and breaks; employer name and RFC or employer registration; worker name, CURP and position. |
| Retention | At least the last year, and one year after the employment ends. Each worker can consult the records and ask for a correction within 15 days. |

## Rules for copy

- Never write that the register is mandatory for every company on 1 Jan 2027 (it was, before PR #1360 corrected it). The 1 Jan 2027 date belongs to the 46-hour limit.
- Never claim that Jornada "cumple" (complies with) every requirement: JSON export is not verified and offline punches are built but switched off
  pending legal review. Describe what it does, and keep features in development as "en desarrollo".
- Never write "garantiza" or promise a legal outcome. The campaign builder (`build_import.py --check`) rejects guarantee wording and prices.
