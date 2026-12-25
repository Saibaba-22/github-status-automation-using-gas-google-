# SETUP — zero to working, step by step

Follow top to bottom. Every step tells you **what to click** and **what you should see**.
Total time: ~10 minutes. Nothing here needs coding.

---

# PHASE 0 — What you need ready (2 min)

**0.1** A Google account (Gmail or Workspace) — this is where the mails are sent **from**.
**0.2** Your GitHub username.
**0.3** Your two files: `code.gs` and `index.html`.
**0.4** Decide the schedule (defaults are fine):
   - Weekly: **Saturday 19:00 IST**
   - Monthly: **last day of the month, 08:00 IST**

---

# PHASE 1 — Create the GitHub token (2 min)

**1.1** Open <https://github.com> → click your avatar (top-right) → **Settings**.
**1.2** In the left sidebar, scroll down to **Developer settings** (very bottom).
**1.3** Click **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
**1.4** Fill in:
   - **Token name**: `Apps-Script-GitHub-Report`
   - **Expiration**: 90 days (or "No expiration" if you accept the risk) → **put a reminder to renew**
   - **Resource owner**: your own account
   - **Repository access**: **Public Repositories (read-only)**
**1.5** Scroll to **Permissions** → **Repository permissions** → find **Contents** → set to **Read-only**
   → (`Metadata` flips to Read-only automatically — that is normal)
**1.6** Leave Account permissions untouched.
**1.7** Click **Generate token** → **copy the token now** (`github_pat_…`). GitHub shows it **once**.

> Want your **private** repos included too? Use **Repository access → All repositories** instead.
> Prefer a classic token? **Tokens (classic) → Generate new token** with scopes `repo` + `read:user`.

**1.8** Save the token in a temporary note. You paste it in Phase 8 and it then lives only in Script Properties.

---

# PHASE 2 — Create the spreadsheet (1 min)

**2.1** Go to <https://sheets.new> → rename it e.g. `GitHub Activity Log`.
**2.2** Look at the URL:
```
https://docs.google.com/spreadsheets/d/ 1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789 /edit#gid=0
                                        └────────── copy THIS part ──────────┘
```
**2.3** Copy that id (between `/d/` and `/edit`). Note it down.

> **Do not** create any tab or headers — the script makes `Dec-2026` and `Summary` itself.

---

# PHASE 3 — Create the Apps Script project (1 min)

**3.1** Open <https://script.google.com/home> (make sure the right Google account is selected, top-right).
**3.2** Click **+ New project**.
**3.3** The editor opens with a file `Code.gs` containing `function myFunction() {}`.
**3.4** Click the project title **"Untitled project"** (top-left) → rename to **`GitHub Update Automation`** → **Rename**.

---

# PHASE 4 — Paste the backend (1 min)

**4.1** Click inside `Code.gs`, press **Ctrl+A** (Windows) / **Cmd+A** (Mac), then **Delete** — everything must go.
**4.2** Open **`code.gs`** from your folder, copy **all** of it, paste into the editor.
**4.3** Go to **line 38** and paste your spreadsheet id between the quotes:
```javascript
var MY_SHEET_ID      = '';
                       ↓
var MY_SHEET_ID      = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
```
**4.4** Press **Ctrl+S / Cmd+S** to save. ✅ *You should see "Saved" and no red error markers.*

---

# PHASE 5 — Add the web app file (1 min)

**5.1** In the left panel, hover the **Files** header → click **+** → **HTML**.
**5.2** A dialog asks for a name. Type exactly **`index`** → **Enter**.
   ⚠️ **Not** `index.html` — Apps Script adds `.html` itself. Typing `index.html` creates `index.html.html` and the page will fail.
**5.3** A new file `index.html` appears, containing some boilerplate. **Ctrl+A → Delete**.
**5.4** Open **`index.html`** from your folder, copy **all** of it, paste.
**5.5** **Ctrl+S** to save.

✅ *Left panel now shows two files: `Code.gs` and `index.html`.*

---

# PHASE 6 — Set the time zone (30 sec)

**6.1** Click the **⚙ Project Settings** icon in the left sidebar.
**6.2** Find **Time zone** → click it → choose **(GMT+05:30) India Standard Time**.
**6.3** Click **Save settings**.

> This controls when "19:00" actually fires. Skip it and your Saturday mail may arrive at an odd hour.

---

# PHASE 7 — Authorise + create the sheet tabs (2 min)

**7.1** In the toolbar above the code, find the **function dropdown** (it currently says something like `myFunction` or `doGet`).
**7.2** Click it → select **`setupLogSheet`**.
**7.3** Click **▶ Run**.
**7.4** Google shows **"Authorization required"** → click **Review permissions**.
**7.5** Choose your Google account.
**7.6** You will see **"Google hasn't verified this app"** — this is normal for your own script.
   → Click **Advanced** (bottom-left) → **Go to GitHub Update Automation (unsafe)** → **Continue**.
**7.7** Tick all the permission checkboxes → **Allow**.
   You should be granting: *connect to an external service*, *see/edit/delete your spreadsheets*, *send email as you*, *manage triggers*.
**7.8** Wait for the run to finish. Look at the **Execution log** at the bottom:

```
Execution started
Execution completed
```

**7.9** Switch to your spreadsheet tab → refresh → you should now see **`Summary`** and **`Dec-2026`** tabs (or `Jan-2027` etc. depending on the month).
   The `Dec-2026` tab has a grey/dark header row with 21 columns.

---

# PHASE 8 — Verify the sheet write (30 sec)

**8.1** Function dropdown → **`testSheetLog`** → **▶ Run**.
**8.2** Execution log should end with:
```
Row written to tab "Dec-2026" (row 2).
```
**8.3** Check the sheet: one row with today's date/time, `Test`, `Sent`, and the note `Written by testSheetLog()`.

> If this says *"Sheet log is not configured yet"* → your id on line 38 is blank or the quotes are broken.
> If it says *"You do not have permission to access that spreadsheet"* → use a sheet **you own**.

---

# PHASE 9 — Run the full pre-flight (30 sec)

**9.1** Function dropdown → **`preflightCheck`** → **▶ Run**.
**9.2** Read the Execution log. It must look like this (the trigger line may say FAIL at this point — fine):

```
PASS  GitHub username — yourname
FAIL  GitHub token stored — missing — Save & verify
FAIL  Report e-mail — missing
•     CC — none
FAIL  GitHub profile — HTTP 401 (or nothing)
FAIL  Sheet log access — ...
FAIL  Triggers installed — none
•     Weekly plan — SATURDAY 19:00
•     Monthly plan — last day of month 08:00
•     Time zone — Asia/Kolkata · project: Asia/Kolkata
```

The **username / token / e-mail** lines stay FAIL until Phase 12 — that is expected, they are filled in the web page, not here.
The lines that **must** be PASS right now: **Sheet log access**, **Tab Dec-2026**, **Summary tab**.

---

# PHASE 10 — Deploy the web app (1 min)

**10.1** Click **Deploy** (top-right) → **New deployment**.
**10.2** Click the **gear icon ⚙** next to "Select type" → choose **Web app**.
**10.3** Fill in:
   - **Description**: `v1`
   - **Execute as**: **Me (your@gmail.com)** ← must be you
   - **Who has access**: **Only myself**
**10.4** Click **Deploy**.
**10.5** Copy the **Web app URL** — it ends in **`/exec`**. Save it as a bookmark.
**10.6** Click **Done**.

---

# PHASE 11 — Fill in the details on the page (2 min)

**11.1** Open the **`/exec`** URL in a new tab.
   You should see a light-green/yellow page titled *GitHub Update Automation* with a **not configured** pill.
   (First load may re-ask for permission — same **Advanced → Continue → Allow** flow.)
**11.2** Fill **1 · Connection**:
   - **GitHub username**: `yourname` (no `@`)
   - **Personal Access Token**: paste the `github_pat_…` from Phase 1
   - **Report e-mail(s)**: `you@gmail.com` (comma-separate for more)
   - **CC**: leave empty
**11.3** Fill **2 · Schedule** (defaults are already correct):
   - Weekly day: **Saturday**, hour **19:00**
   - Monthly: **Last day of the month**, hour **08:00**
   - Time zone: **Asia/Kolkata**
**11.4** Keep **"Install / refresh the triggers when I save"** ticked.
**11.5** Click **Save & verify**.
**11.6** You should see a toast: **"Saved. Verified as yourname · N followers."**
   The page turns **green**, the pill reads **automation live**, and the token field clears itself (normal — it is now stored).

> Error here? Nothing is scheduled yet, so it is safe to fix and retry:
> - `401 Unauthorized` → token mistyped/expired
> - `GitHub user "x" was not found` → username typo
> - `the token belongs to @other` → wrong token; check the warning banner

---

# PHASE 12 — Install the triggers (1 min)

**12.1** Go back to the Apps Script tab → function dropdown → **`installTriggers`** → **▶ Run**.
   (Equivalent: press **Install triggers** in the web page. Doing it here guarantees the console confirms it.)
**12.2** Execution log ends with:
```
Triggers installed
```
**12.3** Now verify them: click the **⏰ Triggers** icon (clock) in the left sidebar. You should see **5 rows**:

| Function | Event |
|---|---|
| `sendWeeklyReportScheduled` | Week timer — Saturday 19:00 |
| `sendMonthlyReportEndOfMonth` | Month timer — day 28 |
| `sendMonthlyReportEndOfMonth` | Month timer — day 29 |
| `sendMonthlyReportEndOfMonth` | Month timer — day 30 |
| `sendMonthlyReportEndOfMonth` | Month timer — day 31 |

> 4 monthly rows are correct: only one of them actually sends, the others stop themselves in
> `isLastDayOfMonth()`. That is how "last day of month" is emulated.
> Chose *"1st of the next month"*? You get **2 rows** (weekly + day 1) — also correct.

**12.4** Run **`preflightCheck`** one final time. Now **every line should read PASS**.

---

# PHASE 13 — Prove it end to end (3 min)

Do these four checks in the web page, in order:

**13.1** Click **Send test mail** → toast *"Test mail sent to …"* → check inbox (and Spam once).
**13.2** Click **Send weekly report** → toast *"Weekly report sent to … · N update(s)"*.
**13.3** Open the mail and confirm:
   - Subject is either `✅ GitHub weekly update · @you · N commits in M repos`
   - or `Your GitHub account has no update since a week — kindly update it (@you)` if you were idle
   - Background is **green** (active) or **yellow** (quiet)
   - Header shows your name, @username, followers, following, public repos
   - Day rows are tinted dark→light by how much you did that day
**13.4** Switch to the spreadsheet → the `Dec-2026` tab now has a **Weekly** row with commits, repos, status, and top repo. The **Summary** tab shows counts.

✅ **Setup complete.** From here the mails arrive on their own — you never need to open anything again.

---

# PHASE 14 — Confirm the schedule is really armed

**14.1** Open the web page → the **Status** card should read:
```
Weekly      Saturday · 19:00
Monthly     last day · 08:00
Triggers    5 installed
Sheet log   Dec-2026
Last weekly 06 Dec, 09:12
```
**14.2** You can also see it in the Apps Script sidebar: **Executions** lists every run (manual and trigger) with status Completed/Failed. After the first real Saturday, a `sendWeeklyReportScheduled` row appears there **without you doing anything**.

---

# DAILY DRIVING — the only three things you'll ever do again

**A. Change recipients / schedule**
Open the `/exec` URL → edit fields → **Save & verify** → **Install triggers**. Done.

**B. Change code**
Edit in the editor → **Ctrl+S** → **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**.
(Triggers pick up saved code by themselves; the web page needs the new version.)

**C. Renew the token** (when it expires, you'll see `401` in the log)
GitHub → new token → paste in the web page → **Save & verify**.

---

# IF SOMETHING BREAKS

| Symptom | Fix |
|---|---|
| Page says *"Script function not found: doGet"* | The HTML file is named `index.html` instead of `index` → rename it |
| `Authorization required` every time | You approved with a different Google account than the one running the sheet |
| `401 Unauthorized` in the log | Token expired/revoked → new PAT → **Save & verify** |
| `You do not have permission to call SpreadsheetApp.openById` | You skipped Phase 7 → run `setupLogSheet` and approve |
| No mail on Saturday | **Install triggers** was never pressed, or the trigger list is empty |
| Mail arrives but the sheet is empty | `MY_SHEET_ID` blank, or the id was set *after* deploying → set it, run `setupLogSheet`, deploy new version |
| Two mails same day | Old leftover triggers → **Remove triggers** → **Install triggers** |
| Mail in Spam | Mark "not spam" once; add the sender to contacts |
| Changed the code, page unchanged | You edited but didn't publish → **New version** |
| `403 rate limit` | Rare; the error names the reset time. A PAT allows 5 000 calls/hour |

---

# FINAL CHECKLIST (tick all 8)

- [ ] PAT created with *Contents: Read-only* (1.5)
- [ ] Spreadsheet id copied (2.3)
- [ ] `code.gs` pasted, **line 38** has the id (4.3)
- [ ] HTML file named exactly **`index`** (5.2)
- [ ] Project time zone = Asia/Kolkata (6.2)
- [ ] `setupLogSheet` run, Sheet permission granted, `Dec-2026` + `Summary` tabs exist (7.9)
- [ ] Web app deployed, `/exec` saved, **Save & verify** succeeded (11.6)
- [ ] **5 triggers** listed, `preflightCheck` all PASS (12.3–12.4)

Then Phase 13 proves it with a real mail.
