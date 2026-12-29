# Fleet Posture

Endpoint compliance dashboard for a small clinic IT team: which devices put patient data at risk right now, why, and the exact commands to fix them.

**Live demo:** https://fleet-posture.vercel.app

Cedarline Health is a fictional outpatient group with 9 clinics, 162 staff and a three-person IT team looking after about 180 devices. Every device, person and vendor in the demo is made up, and the data never leaves your browser.

![Overview: fleet score gauge, device bands, workload and a Start here panel](docs/screenshots/overview.png)

## The problem

A three-person IT team has a device management console, an antivirus console, a warranty spreadsheet and an HR leaver list. None of them answers the question the Security Officer actually asks: "which laptops would turn a theft into a reportable breach, and when will they be fixed?"

The raw data is all there, but it is spread across tools, in different formats, and every view is "all devices" rather than "the twelve that matter this week". Exceptions live in email threads and never expire. Leadership gets a number once a quarter with no trend behind it.

## What it does

- **Fleet heat grid.** One tile per device, grouped by clinic, department or OS, coloured by posture score. Filter by location, department, OS, failing rule or band; the filters live in the URL so a view can be shared. Click a tile for the device drawer: facts, every check with the evidence found, recommended fixes with copyable commands, and a 12-week history of what changed on that device.
- **Policy engine with an editable baseline.** 14 rules (encryption, key escrow, patch age, critical patch grace period, supported OS, MDM, EDR, firewall, screen lock, local admins, check-in age, owner still employed, Windows edition, warranty). Each rule can be switched off, given a different severity or threshold, and every score, trend point and report recomputes at once.
- **Rule failures and playbooks.** Rules ranked by risk (failing devices times severity weight). Each rule shows its HIPAA and CIS v8 mapping, the failing devices, and a remediation playbook with steps and real commands per platform (`manage-bde`, `Enable-BitLocker`, `fdesetup`, `softwareupdate`, `sysadminctl`, `ufw` and so on) with copy to clipboard.
- **Exceptions with expiry.** Each exception records the reason, compensating control, requester, approver and expiry date. The policy is enforced, not just written down: approver cannot be the requester, critical rules need the Privacy & Security Officer, and an exception can last at most 90 days for critical rules (180 for high and medium, 365 for low). When an exception expires the failure counts again, automatically.
- **Trend and drift.** 12 weekly snapshots, all scored with the current baseline so the line is comparable. Pick any two points to see exactly what changed: devices that got worse, checks fixed, new devices, retired devices, and deltas per rule.
- **CSV import.** Upload an MDM export in whatever column format your tool produces, map its columns to the fields the baseline needs (the mapper suggests a mapping from common header names), see row-level validation errors with file line numbers, preview the new fleet score, then import it as a new snapshot. A downloadable sample uses a different column layout, US dates and five deliberately broken rows.
- **Bulk remediation tickets.** Select failing devices in the grid, table or rule page and raise one ticket per device with priority, due date, assignee by site and the playbook steps in the description. Tickets are stored, filterable, and exportable as CSV.
- **Leadership report.** A printable one-page compliance report: fleet score, comparison with an earlier snapshot, top risks with HIPAA citations, what was fixed and what got worse, scores by clinic, accepted risk, and the scoring method. Print or save as PDF from the browser.

![Fleet heat grid with the device drawer open](docs/screenshots/fleet-drawer.png)

![Rule failures page with the BitLocker remediation playbook](docs/screenshots/rule-playbook.png)

![Trend chart and drift comparison between two snapshots](docs/screenshots/trend-drift.png)

## How it works

```mermaid
flowchart LR
  seed["Seed generator<br/>(deterministic, 12 weeks)"] --> snaps
  csv["CSV upload"] --> map["Column mapping<br/>+ row validation"] --> snaps
  snaps[("Snapshots<br/>IndexedDB")] --> eval
  rules["Baseline<br/>(enabled, severity, thresholds)"] --> eval
  exc["Exceptions<br/>(status as of snapshot date)"] --> eval
  eval["evaluateFleet()<br/>per-device checks + scores"] --> views["Grid, rules, trend,<br/>drift, report"]
  eval --> tickets["Tickets"]
```

- **Everything runs in the browser.** There is no server and no API. Snapshots, exceptions, tickets and baseline settings are stored in IndexedDB through Dexie. If IndexedDB is blocked (for example in some private windows) the app runs in memory and says so. "Reset demo data" in the top bar wipes the store and reseeds it.
- **Deterministic seed.** The demo fleet is built from a fixed seed relative to today's date, so a fresh load always shows the same story. History is simulated backwards from the current state: each device has a patch profile (prompt, slow or stuck) driven by a vendor release calendar (Windows second-Tuesday updates, Apple and Linux cadences), plus dated events such as a BitLocker fix, a screen lock policy rollout, a replaced Windows 10 PC or a new hire. Every weekly snapshot is therefore consistent with the current one rather than random.
- **Scoring.** Each device starts at 100 and loses 40, 15, 6 or 2 points per failing critical, high, medium or low check, floored at 0. Bands: healthy 90 and up, watch 70 to 89, at risk 50 to 69, critical under 50. The fleet score is the mean of device scores. Excepted and not-applicable checks cost nothing. A rule that needs a field the imported CSV did not provide returns "not applicable" instead of guessing.
- **Exceptions are evaluated as of each snapshot's date**, so the trend line shows exceptions starting and expiring at the right time.
- **Domain logic is separate from the UI.** Everything that decides a result lives in `src/domain/` as plain TypeScript with unit tests. The React views only display and edit it.

### Project layout

```
src/
  domain/      rules, scoring, exceptions, seed, drift, csv, importer, playbooks, tickets, report (+ tests)
  state/       Dexie database and the React store
  components/  gauge, sparkline, trend chart, device drawer, shell, shared UI
  views/       one lazily loaded file per page
  styles/      the whole theme, including print styles
e2e/           Playwright smoke tests and the README screenshot script
```

## Framework mapping

| Rule   | Check                                           | Default severity | HIPAA Security Rule (45 CFR)                                                                  | CIS Controls v8                                       |
| ------ | ----------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| ENC-01 | Disk encryption on                              | Critical         | 164.312(a)(2)(iv) Encryption and decryption; 164.312(e)(2)(ii) Encryption                     | 3.6 Encrypt data on end-user devices                  |
| ENC-02 | Recovery key escrowed                           | High             | 164.312(a)(2)(ii) Emergency access procedure; 164.308(a)(7)(ii)(A) Data backup plan           | 3.6                                                   |
| PAT-01 | OS updates current (30 days)                    | High             | 164.308(a)(1)(ii)(B) Risk management                                                          | 7.3 Automated OS patch management                     |
| PAT-02 | Critical patches within grace (14 days)         | Critical         | 164.308(a)(1)(ii)(B) Risk management; 164.308(a)(5)(ii)(B) Protection from malicious software | 7.3, 7.4                                              |
| OS-01  | Supported OS version                            | Critical         | 164.308(a)(1)(ii)(B) Risk management                                                          | 2.2 Authorized software is supported                  |
| MDM-01 | Enrolled in device management                   | High             | 164.310(d)(1) Device and media controls                                                       | 1.1 Asset inventory; 4.1 Secure configuration process |
| EDR-01 | Endpoint protection healthy (signatures 3 days) | Critical         | 164.308(a)(5)(ii)(B) Protection from malicious software                                       | 10.1 Anti-malware; 10.2 Signature updates             |
| FW-01  | Host firewall on                                | Medium           | 164.312(a)(1) Access control; 164.312(e)(1) Transmission security                             | 4.5 Firewall on end-user devices                      |
| LCK-01 | Automatic screen lock (15 min, 5 on tablets)    | Medium           | 164.312(a)(2)(iii) Automatic logoff                                                           | 4.3 Automatic session locking                         |
| ADM-01 | No unmanaged local admins                       | High             | 164.308(a)(4)(ii)(B) Access authorization; 164.312(a)(1) Access control                       | 5.4 Restrict admin privileges                         |
| CHK-01 | Checked in recently (14 days)                   | High             | 164.312(b) Audit controls; 164.310(d)(1) Device and media controls                            | 1.2 Address unauthorized assets                       |
| OWN-01 | Owned by an active employee                     | High             | 164.308(a)(3)(ii)(C) Termination procedures; 164.310(d)(2)(iii) Accountability                | 1.1                                                   |
| EDN-01 | Business edition of Windows                     | High             | 164.310(d)(1) Device and media controls                                                       | 4.1                                                   |
| HW-01  | Hardware under warranty                         | Low              | none                                                                                          | 1.1                                                   |

The mapping is a practical reading of which safeguard each check gives evidence for. It is not legal advice and does not make a device "HIPAA compliant" on its own.

## Run it locally

Requires Node 22 and pnpm.

```sh
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install
pnpm dev          # http://localhost:5402
```

Other scripts:

| Script             | What it does                                                                       |
| ------------------ | ---------------------------------------------------------------------------------- |
| `pnpm build`       | Typecheck and build the static site into `dist/`                                   |
| `pnpm preview`     | Serve the build on port 5402 with the same security headers as production          |
| `pnpm lint`        | ESLint and Prettier check                                                          |
| `pnpm typecheck`   | TypeScript in strict mode, no emit                                                 |
| `pnpm test`        | Unit tests (Vitest)                                                                |
| `pnpm test:e2e`    | Builds, serves and runs the Playwright smoke tests in your installed Google Chrome |
| `pnpm screenshots` | Regenerates the README screenshots                                                 |

No environment variables, keys or accounts are needed.

## Tests

- **119 unit tests** in `src/domain/` cover every rule's pass, fail and not-applicable paths and thresholds, scoring weights and bands, exception status and expiry (including the exact day an exception stops counting), the exception approval policy, CSV parsing (quotes, CRLF, BOM) and formula-injection escaping, column mapping and row validation for the sample export, the drift diff between snapshots, the seed's consistency across weeks, ticket generation and de-duplication, and the leadership report.
- **11 Playwright smoke tests** run against the production build served with the production Content Security Policy. They cover the overview, the device drawer and ticket creation, bulk tickets from a filtered table, copying a playbook command, the exception approval rules, the full CSV import with the sample file, an empty upload error, baseline edits and reset, the print layout, no sideways scrolling at 375px, and a check that the built HTML has no inline scripts. Any console error or CSP violation fails the test.
- CI (`.github/workflows/ci.yml`) runs install, lint, typecheck, unit tests, build and the smoke tests on every push.

## Security notes

- **No server, no data leaves the browser.** Uploaded CSV files are parsed locally and stored only in this browser's IndexedDB. There is no analytics, tracking or third-party request.
- **Strict headers** (see `vercel.json`, also applied by `pnpm preview`):
  - `Content-Security-Policy` with `default-src 'self'`, `script-src 'self'` and `style-src 'self'` (no `unsafe-inline`), `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`.
  - `Strict-Transport-Security` (two years, preload), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.
  - `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` set to `same-origin`.
  - `Permissions-Policy` disabling camera, microphone, geolocation, payment, USB, serial and Bluetooth.
- **No inline scripts or data URIs.** The build never inlines assets, so fonts and icons load from the site itself under the CSP. Dynamic colours are set through the CSS object model, which the CSP allows, rather than inline style attributes.
- **Uploads are checked**: .csv or .txt files only, 5 MB maximum, every row validated before anything is stored.
- **CSV exports guard against formula injection**: cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed so spreadsheet apps treat them as text.
- **Fonts are self-hosted** (JetBrains Mono and IBM Plex Sans Condensed via Fontsource). No font CDN.
- **Honest limits.** This is a single-user demo with no sign-in, so the requester and approver on an exception are picked from a list rather than proven. In a real deployment those would come from the identity provider, and the approval would be recorded somewhere the requester cannot edit.

## Built by

Built by [Syed Afthab](https://afthab-in.github.io/).

MIT licensed. See [LICENSE](LICENSE).
