<p align="center">
  <img src="assets/ui-mockup.svg" alt="GitHub Update Automation — interactive web app" width="640">
</p>

<h1 align="center">GitHub Update Automation</h1>

<p align="center">
  A zero-code Google Apps Script that emails you (and your team) a beautiful weekly &amp; monthly digest of your GitHub activity — straight from a spreadsheet, on a schedule, with nothing to host.
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green">
  <img alt="Platform: Google Apps Script" src="https://img.shields.io/badge/platform-Google%20Apps%20Script-blue">
  <img alt="Data: Google Sheets" src="https://img.shields.io/badge/data-Google%20Sheets-orange">
  <img alt="Mail: Gmail" src="https://img.shields.io/badge/mail-Gmail-34A853">
  <img alt="Status: automation live" src="https://img.shields.io/badge/status-automation%20live-2e7d32">
</p>

> 💡 **This README is interactive** — click any <strong>▸</strong> below to expand setup, FAQ, and troubleshooting without leaving the page.

---

## 📑 Table of Contents

- [What it does](#what-it-does)
- [✨ Features](#-features)
- [🎬 How it works](#-how-it-works)
- [🚀 Quick start](#-quick-start)
- [📂 Repository structure](#-repository-structure)
- [❓ FAQ](#-faq)
- [🛠 Troubleshooting](#-troubleshooting)
- [🤝 Contributing](#-contributing)
- [Author](#author)
- [📄 License](#-license)

---

## What it does

You connect a GitHub account and an email address through a small **interactive web page**. The script then:

1. Pulls your public GitHub events (commits, repos, streaks) on a schedule.
2. Renders a colour‑graded digest — green when you're active, yellow when you've been quiet.
3. Emails it to you (and optional CCs) **every Saturday 19:00 IST** and on the **last day of the month 08:00 IST**.
4. Logs every run to a Google Sheet so you keep a permanent, auditable history.

No servers, no cron jobs, no credit card. Just Google + GitHub.

---

## ✨ Features

- 🌐 **Interactive config page** — fill forms, click buttons, watch live toasts and a status pill.
- 🔐 **Read‑only GitHub token** — fine‑grained PAT with `Contents: Read-only`; the token lives only in Script Properties.
- 📧 **Pretty HTML email** — subject like `✅ GitHub weekly update · @you · 12 commits in 5 repos`, day rows tinted by activity.
- 🗓 **Two schedules** — weekly + monthly, fully editable from the page.
- 📊 **Spreadsheet log** — a `Dec-2026`-style month tab (21 columns) + a `Summary` tab.
- ✅ **Preflight check** — 6 self‑tests that must all read `PASS` before you trust it.
- 🧪 **On‑demand buttons** — *Send test mail*, *Send weekly report*, *Install / Remove triggers*.
- 🔧 **Time‑zone aware** — fires on IST regardless of where Google's servers run.

---

## 🎬 How it works

```
┌─────────────────┐   doGet()   ┌──────────────────────────┐
│  Browser (/exec)│ ──────────▶ │  index.html  (interactive) │
└─────────────────┘             └────────────┬─────────────┘
                                             │ google.script.run
                                             ▼
┌─────────────────────────────────────────────────────────┐
│  code.gs  (Google Apps Script)                           │
│  • verifies GitHub token  • builds the digest email      │
│  • writes the Sheet log    • installs time-based triggers │
└───────────┬───────────────────────────┬──────────────────┘
            │ REST                        │ SMTP
            ▼                             ▼
     ┌──────────────┐            ┌──────────────────┐
     │ GitHub API   │            │ Gmail (you@…)    │
     └──────────────┘            └──────────────────┘
            │                             │
            ▼                             ▼
     ┌──────────────┐            ┌──────────────────┐
     │ Google Sheet │            │  You + CCs       │
     │ (log + summary)          │  (inbox)          │
     └──────────────┘            └──────────────────┘
```

<details>
<summary><strong>▶ Click to see the end‑to‑end flow in words</strong></summary>

1. **You configure** the app once on its `/exec` page (username, PAT, emails, schedule) and click **Save & verify**.
2. **A trigger fires** (Saturday 19:00 / last day 08:00) and calls `sendWeeklyReportScheduled` or `sendMonthlyReportEndOfMonth`.
3. **code.gs** fetches your GitHub events for the window, aggregates commits/repos/streaks, and renders the HTML email.
4. **Gmail** sends it; **Sheets** records the run (date, commits, repos, status, top repo).
5. **You just watch** the digests arrive — no maintenance unless the token expires.

</details>

---

## 🚀 Quick start

Full click‑by‑click instructions live in **[SETUP.md](SETUP.md)** (≈10 minutes, no coding). Here's the shape of it:

<details open>
<summary><strong>Phase 1–3 · Tokens, Sheet &amp; Script project</strong></summary>

- **1.** Create a fine‑grained GitHub PAT → `Contents: Read-only` → copy it (shown once).
- **2.** Open <https://sheets.new>, copy the spreadsheet **id** from the URL.
- **3.** Open <https://script.google.com> → **+ New project** → rename to `GitHub Update Automation`.

</details>

<details>
<summary><strong>Phase 4–6 · Paste backend, add page, set time zone</strong></summary>

- **4.** Paste **`code.gs`**, put your Sheet id on **line 38** (`var MY_SHEET_ID = '…'`), save.
- **5.** Add an HTML file named exactly **`index`** (not `index.html`!) and paste **`index.html`**.
- **6.** Project Settings → Time zone → **(GMT+05:30) India Standard Time**.

</details>

<details>
<summary><strong>Phase 7–9 · Authorise, verify, preflight</strong></summary>

- **7.** Run `setupLogSheet` → grant permissions → the `Summary` and `Dec-2026` tabs appear.
- **8.** Run `testSheetLog` → a test row is written.
- **9.** Run `preflightCheck` → Sheet/Summary/tab lines should read **PASS**.

</details>

<details>
<summary><strong>Phase 10–14 · Deploy, fill in, install triggers, prove it</strong></summary>

- **10.** **Deploy → New deployment → Web app** (Execute as *Me*, access *Only myself*) → copy the `/exec` URL.
- **11.** Open `/exec`, fill **Connection** + **Schedule**, click **Save & verify** → page turns green, pill reads *automation live*.
- **12.** Run `installTriggers` → **5 triggers** listed.
- **13.** Click **Send test mail** / **Send weekly report** → check your inbox + the Sheet.
- **14.** Confirm the **Status** card: 5 triggers, `Dec-2026` log, last run timestamp.

</details>

---

## 📂 Repository structure

```text
github-update-automation/
├── README.md          ← you are here (interactive overview)
├── SETUP.md           ← full step‑by‑step setup guide
├── code.gs            ← Apps Script backend (provided by you)
├── index.html         ← interactive web app UI (provided by you)
└── assets/
    └── ui-mockup.svg  ← preview of the web app shown above
```

> `code.gs` and `index.html` are your project files — drop them into this folder before pushing. They are intentionally **not** committed here.

---

## ❓ FAQ

<details>
<summary><strong>▶ Do I need to know how to code?</strong></summary>

No. You copy‑paste two files and click buttons. The hardest part is creating a token (Phase 1).

</details>

<details>
<summary><strong>▶ Why a fine‑grained token with read‑only Contents?</strong></summary>

The script only *reads* your public GitHub activity to build the report — it never writes to GitHub. A read‑only, fine‑grained PAT limits blast radius if the token ever leaks. Prefer a classic token? Use scopes `repo` + `read:user` instead.

</details>

<details>
<summary><strong>▶ Why are there 4 monthly triggers instead of 1?</strong></summary>

Apps Script has no "last day of month" timer, so we register day 28/29/30/31 and `isLastDayOfMonth()` self‑cancels the non‑matching ones. Only the real last day actually sends.

</details>

<details>
<summary><strong>▶ Can I include private repos?</strong></summary>

Yes — choose **Repository access → All repositories** when creating the PAT (and accept the broader scope). Everything else stays the same.

</details>

<details>
<summary><strong>▶ What if I change the code later?</strong></summary>

Edit in the editor → **Ctrl+S** → **Deploy → Manage deployments → ✏️ → New version → Deploy**. Triggers pick up saved code automatically; the web page needs the new version.

</details>

---

## 🛠 Troubleshooting

<details>
<summary><strong>▶ Common symptoms &amp; fixes</strong></summary>

| Symptom | Fix |
|---|---|
| *Script function not found: doGet* | The HTML file is named `index.html` instead of `index` → rename it |
| *Authorization required* every time | You approved with a different Google account than the sheet's owner |
| `401 Unauthorized` in the log | Token expired/revoked → new PAT → **Save & verify** |
| *No permission to call SpreadsheetApp.openById* | You skipped Phase 7 → run `setupLogSheet` and approve |
| No mail on Saturday | **Install triggers** was never pressed, or the trigger list is empty |
| Mail arrives but the sheet is empty | `MY_SHEET_ID` blank, or set *after* deploying → set it, run `setupLogSheet`, deploy new version |
| Two mails same day | Old leftover triggers → **Remove triggers** → **Install triggers** |
| Mail in Spam | Mark "not spam" once; add the sender to contacts |
| `403 rate limit` | Rare; the error names the reset time. A PAT allows 5 000 calls/hour |

</details>

<details>
<summary><strong>▶ Final checklist (tick all 8 before trusting it)</strong></summary>

- [ ] PAT created with *Contents: Read-only*
- [ ] Spreadsheet id copied
- [ ] `code.gs` pasted, **line 38** has the id
- [ ] HTML file named exactly **`index`**
- [ ] Project time zone = Asia/Kolkata
- [ ] `setupLogSheet` run; `Dec-2026` + `Summary` tabs exist
- [ ] Web app deployed, `/exec` saved, **Save & verify** succeeded
- [ ] **5 triggers** listed, `preflightCheck` all PASS

</details>

---

## 🤝 Contributing

This is a personal automation, but PRs are welcome:

1. Fork the repo and add your `code.gs` / `index.html` (or a patch).
2. Keep the **read‑only** token philosophy and the IST‑safe time‑zone handling.
3. Update `SETUP.md` if you change setup steps.
4. Open a PR with a short description of the change.

---

## Author

**SAIBABA KOLA** — creator & maintainer  
📧 [k.saibaba2022@email.com](mailto:your@email.com)

Your name and email also appear in [AUTHORS](AUTHORS) and the copyright notice in [LICENSE](LICENSE).

---

## 📄 License

Released under the [MIT License](LICENSE). Do what you like, just don't blame me when your Saturday mail arrives at 19:00 sharp. 😄

<p align="center">
  Maintained by <strong>SAIBABA KOLA</strong> · k.saibaba2022@email.com<br>
  Made with ☕ and Google Apps Script · <a href="SETUP.md">Read the setup guide →</a>
</p>

---

<p align="center">
  <sub>© 2026 YOUR NAME — creator &amp; maintainer of this project.</sub>
</p>
