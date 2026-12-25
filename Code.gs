/* ============================================================================
   GitHub Update Automation  ·  code.gs   (Google Apps Script — V8 runtime)
   ----------------------------------------------------------------------------
   WHAT IT DOES
   • Weekly (every Saturday) e-mail:
       name, username, followers, following, public repos
       + every repo/commit change of the last 7 days (day + date + time)
       + if nothing happened all week it mails the alert:
         "Your GitHub account has no update since a week. Kindly update it."
   • Month-end e-mail (last day of the month, or 1st of next month):
       overall summary (how many updates, which repos, status)
       + detailed day-by-day and repo-by-repo breakdown
   ----------------------------------------------------------------------------
   FILES IN THIS PROJECT
     code.gs      <- this file   (paste into the Apps Script editor)
     index.html   <- web app UI  (File > New > HTML file, name it "index")
   ----------------------------------------------------------------------------
   QUICK SETUP
     1. script.google.com  >  New project  >  paste this file into Code.gs
     2. +  >  HTML  >  name it "index"  >  paste index.html
     3. Deploy  >  New deployment  >  Web app  (Execute as: Me, Access: Only me)
     4. Open the web app URL, fill in username + PAT + e-mail, press
        "Save & verify" then "Install triggers".  Done.
     Note: Project Settings > Time zone should be set to your zone (Asia/Kolkata).
   ----------------------------------------------------------------------------
   PAT (fine-grained token) needs read access to:
     • User permissions  ->  read-only   (profile, followers)
     • Repository / Public repositories  ->  Contents: read-only, Metadata: read-only
   A classic token with the "repo" + "read:user" scopes also works.
   The token is stored ONLY in Script Properties — it never reaches the browser.
   ============================================================================ */

/* ==== 1. EDIT ME — the only values you may need to change ================= */

/* The single REQUIRED value: your Google Spreadsheet id.
   Take it from the sheet URL:
   docs.google.com/spreadsheets/d/  >>>1AbCdEfGhIjKlMnOpQrStUvWxYz<<<  /edit      */
var MY_SHEET_ID      = 'GOOGLE-SPREAD-ID';               // <-- PASTE THE ID BETWEEN THE QUOTES

/* Optional — sheet log behaviour */
var MY_TAB_FORMAT    = 'MMM-yyyy';       // tab name pattern  ->  "Dec-2026"
var MY_SUMMARY_TAB   = true;             // also keep a "Summary" tab with per-month totals
var MY_HEADER_BG     = '#0d1117';        // header row colour of the monthly tabs
var MY_HEADER_FG     = '#ffffff';        // header row text colour

/* Optional — fallback schedule. These are used ONLY until you press
   "Save & verify" in the web app; after that the values you saved there win. */
var DEFAULT_TIMEZONE     = 'Asia/Kolkata';
var DEFAULT_WEEKLY_DAY   = 'SATURDAY';   // MONDAY..SUNDAY
var DEFAULT_WEEKLY_HOUR  = 19;           // 0-23  (19 = 7 PM)
var DEFAULT_MONTHLY_MODE = 'LAST_DAY';   // 'LAST_DAY' or 'FIRST_DAY'
var DEFAULT_MONTHLY_HOUR = 8;            // 0-23

/* Optional — e-mail palette. The background of the whole mail follows the
   activity level: green when active, light yellow when quiet.                    */
var THEME_ACTIVE_PAGE   = '#e8f6ec';     // mail background when you were active
var THEME_ACTIVE_HEADER = '#0d3b1e';     // header bar when you were active
var THEME_LIGHT_PAGE    = '#fffbe8';     // background for a little activity
var THEME_LIGHT_HEADER  = '#5c4a00';
var THEME_QUIET_PAGE    = '#fff6d8';     // background when nothing happened (yellow alert)
var THEME_QUIET_HEADER  = '#8a4b00';
var THEME_DAY_SCALE     = ['#ffffff', '#d7f5dd', '#9be9a8', '#40c463', '#216e39']; // per-day tint, GitHub style

/* NOT set here on purpose: GitHub username, PAT and report e-mail(s).
   Those live in Script Properties, written by the web app ("Save & verify"),
   so the token never sits in plain text inside your source code.            */

/* ==== 2. INTERNALS — you should not need to touch anything below ========== */

var CFG = {
  APP_NAME: 'GitHub Update Automation',
  VERSION: '1.0.0',
  API: 'https://api.github.com',
  UA: 'GitHub-Update-Automation/1.0 (+Google Apps Script)',
  TZ_FALLBACK: DEFAULT_TIMEZONE,
  MAX_REPO_LIST_PAGES: 3,   // 300 repos max scanned (sorted by pushed_at desc)
  MAX_REPOS_WITH_COMMITS: 50,
  MAX_COMMIT_PAGES: 2,      // 200 commits per repo max
  MAX_EVENT_PAGES: 2,       // 200 public events max
  LOG_KEEP: 25
};

var K = {
  USER: 'GH_USERNAME',
  TOKEN: 'GH_TOKEN',
  EMAILS: 'REPORT_EMAILS',
  CC: 'REPORT_CC',
  TZ: 'REPORT_TIMEZONE',
  WDAY: 'WEEKLY_DAY',
  WHOUR: 'WEEKLY_HOUR',
  MMODE: 'MONTHLY_MODE',    // LAST_DAY | FIRST_DAY
  MHOUR: 'MONTHLY_HOUR',
  SNAP: 'STATS_SNAPSHOT',
  LOG: 'RUN_LOG',
  GUARD: 'MONTHLY_SENT_KEY',
  SHEET_ID: 'LOG_SHEET_ID',     // optional override for SHEET.ID below
  LAST: 'LAST_REPORT'           // compact snapshot of the newest report, used by the web app
};

/* ==== 2. WEB APP ENTRY ===================================================== */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle(CFG.APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/** Called by index.html on load. Never returns the token itself. */
function getSettings() {
  var token = getProp(K.TOKEN);
  var log = readLog();
  return {
    ok: true,
    version: CFG.VERSION,
    username: getProp(K.USER),
    tokenSet: !!token,
    tokenHint: token ? token.slice(0, 4) + '••••' + token.slice(-4) : '',
    emails: getProp(K.EMAILS),
    cc: getProp(K.CC),
    timezone: getProp(K.TZ, DEFAULT_TIMEZONE),
    weeklyDay: getProp(K.WDAY, DEFAULT_WEEKLY_DAY),
    weeklyHour: parseInt(getProp(K.WHOUR, String(DEFAULT_WEEKLY_HOUR)), 10),
    monthlyMode: getProp(K.MMODE, DEFAULT_MONTHLY_MODE),
    monthlyHour: parseInt(getProp(K.MHOUR, String(DEFAULT_MONTHLY_HOUR)), 10),
    triggers: listTriggers(),
    lastWeekly: findLastRun(log, 'weekly'),
    lastMonthly: findLastRun(log, 'monthly'),
    sheetId: logSheetId(),
    sheetTab: Utilities.formatDate(new Date(), tz(), SHEET.TAB_FORMAT),
    lastReport: readLastReport(),
    theme: {
      activePage: THEME_ACTIVE_PAGE, activeHeader: THEME_ACTIVE_HEADER,
      lightPage: THEME_LIGHT_PAGE, lightHeader: THEME_LIGHT_HEADER,
      quietPage: THEME_QUIET_PAGE, quietHeader: THEME_QUIET_HEADER,
      dayScale: THEME_DAY_SCALE
    },
    log: log
  };
}

/** Called by index.html "Save & verify". */
function saveSettings(payload) {
  payload = payload || {};
  var username = String(payload.username || '').trim().replace(/^@/, '');
  var token = String(payload.token || '').trim();
  var emails = String(payload.emails || '').trim();
  var cc = String(payload.cc || '').trim();

  if (!username) throw new Error('GitHub username is required.');
  if (!/^[A-Za-z0-9-]{1,39}$/.test(username)) throw new Error('That does not look like a GitHub username: ' + username);
  if (!emails) throw new Error('At least one report e-mail address is required.');
  emails.split(',').forEach(function (e) {
    e = e.trim();
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new Error('Invalid e-mail address: ' + e);
  });

  // Keep the existing token if the field was left blank (UI never shows it).
  if (!token) token = getProp(K.TOKEN);
  if (!token) throw new Error('A GitHub Personal Access Token is required.');

  // ---- live verification against GitHub ----
  var me = ghApi('/user', { token: token });
  if (me.code === 401) throw new Error('GitHub rejected the token (401 Unauthorized). Check that it is valid and not expired.');
  if (me.code !== 200) throw new Error('Could not verify the token. GitHub said HTTP ' + me.code + (me.message ? ' — ' + me.message : ''));

  var profile = ghApi('/users/' + encodeURIComponent(username), { token: token });
  if (profile.code === 404) throw new Error('GitHub user "' + username + '" was not found.');
  if (profile.code !== 200) throw new Error('Could not load the GitHub profile (HTTP ' + profile.code + ').');

  setProps(buildMap([
    [K.USER, username],
    [K.TOKEN, token],
    [K.EMAILS, emails],
    [K.CC, cc],
    [K.TZ, String(payload.timezone || DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE],
    [K.WDAY, String(payload.weeklyDay || DEFAULT_WEEKLY_DAY).toUpperCase()],
    [K.WHOUR, String(clampInt(payload.weeklyHour, 0, 23, DEFAULT_WEEKLY_HOUR))],
    [K.MMODE, payload.monthlyMode === 'FIRST_DAY' ? 'FIRST_DAY' : DEFAULT_MONTHLY_MODE],
    [K.MHOUR, String(clampInt(payload.monthlyHour, 0, 23, DEFAULT_MONTHLY_HOUR))]
  ]));

  if (payload.autoInstall) installTriggers();

  return {
    ok: true,
    username: profile.data.login,
    name: profile.data.name || '',
    followers: profile.data.followers,
    following: profile.data.following,
    publicRepos: profile.data.public_repos,
    tokenOwner: me.data.login,
    tokenMatchesUser: String(me.data.login).toLowerCase() === String(username).toLowerCase(),
    tokenScopes: me.headers && (me.headers['X-OAuth-Scopes'] || me.headers['x-oauth-scopes'] || ''),
    message: 'Settings verified and saved.'
  };
}

/** "Send test / real e-mail now" buttons. */
function sendWeeklyReportNow() {
  ensureConfigured();
  return runWeeklyReport(true);
}

function sendMonthlyReportNow(mode) {
  ensureConfigured();
  return runMonthlyReport(mode === 'FIRST_DAY' ? 'FIRST_DAY' : 'LAST_DAY', true);
}

function testEmail() {
  var s = settings();
  var opts = {
    to: s.emails,
    subject: '✅ ' + CFG.APP_NAME + ' — test mail',
    htmlBody: '<div style="font:15px/1.6 Segoe UI,Arial,sans-serif;color:#0b1220">' +
      '<p>Your GitHub reporting pipeline is wired up correctly.</p>' +
      '<p><b>User:</b> @' + esc(s.username) + '<br><b>Weekly:</b> every ' + esc(s.weeklyDay) + ' at ' +
      pad(s.weeklyHour) + ':00 ' + esc(s.timezone) + '<br><b>Monthly:</b> ' +
      (s.monthlyMode === 'LAST_DAY' ? 'last day of each month' : '1st of each month') +
      ' at ' + pad(s.monthlyHour) + ':00 ' + esc(s.timezone) + '</p></div>',
    body: 'Test mail from ' + CFG.APP_NAME + '.'
  };
  if (s.cc) opts.cc = s.cc;
  try {
    MailApp.sendEmail(opts);
  } catch (e) {
    recordReport('Test', false, null, opts.subject, s.emails, 'Mail failed: ' + (e && e.message ? e.message : e));
    logRun('test', 'FAILED: ' + (e && e.message ? e.message : e), false, '');
    throw e;
  }
  logRun('test', 'Test mail sent', true, '');
  recordReport('Test', true, null, opts.subject, s.emails, 'Manual test mail');
  return { ok: true, message: 'Test mail sent to ' + s.emails };
}

/* ==== 3. TRIGGERS ========================================================= */

function installTriggers() {
  ensureConfigured();
  removeTriggers(true);
  var s = settings();
  var tz = s.timezone;

  // Weekly — e.g. every SATURDAY 19:00
  ScriptApp.newTrigger('sendWeeklyReportScheduled')
    .timeBased().inTimezone(tz)
    .onWeekDay(ScriptApp.WeekDay[s.weeklyDay] || ScriptApp.WeekDay.SATURDAY)
    .atHour(s.weeklyHour).nearMinute(5).create();

  if (s.monthlyMode === 'FIRST_DAY') {
    ScriptApp.newTrigger('sendMonthlyReportStartOfMonth')
      .timeBased().inTimezone(tz)
      .onMonthDay(1).atHour(s.monthlyHour).nearMinute(5).create();
  } else {
    // "Last day of month" cannot be expressed as a single Apps Script trigger,
    // so we register day 28..31 and a guard only fires on the real last day.
    [28, 29, 30, 31].forEach(function (d) {
      ScriptApp.newTrigger('sendMonthlyReportEndOfMonth')
        .timeBased().inTimezone(tz)
        .onMonthDay(d).atHour(s.monthlyHour).nearMinute(5).create();
    });
  }
  logRun('settings', 'Triggers installed', true, s.weeklyDay + ' ' + pad(s.weeklyHour) + ':00 / ' + s.monthlyMode);
  return { ok: true, message: 'Triggers installed.', triggers: listTriggers() };
}

function removeTriggers(silent) {
  var n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var fn = t.getHandlerFunction();
    if (fn === 'sendWeeklyReportScheduled' || fn === 'sendMonthlyReportEndOfMonth' ||
        fn === 'sendMonthlyReportStartOfMonth' || fn === 'sendWeeklyReport' || fn === 'sendMonthlyReport') {
      ScriptApp.deleteTrigger(t);
      n++;
    }
  });
  if (!silent) logRun('settings', 'Triggers removed', true, n + ' removed');
  return { ok: true, message: n + ' trigger(s) removed.', triggers: listTriggers() };
}

function listTriggers() {
  return ScriptApp.getProjectTriggers().map(function (t) {
    return { fn: t.getHandlerFunction(), type: String(t.getEventType()), id: t.getUniqueId() };
  });
}

/* ---- scheduled entry points ---- */

function sendWeeklyReportScheduled() {
  try { runWeeklyReport(false); } catch (e) { logRun('weekly', 'FAILED: ' + e.message, false, ''); throw e; }
}

function sendMonthlyReportEndOfMonth() {
  try {
    if (!isLastDayOfMonth()) { Logger.log('Not the last day of the month — skipping.'); return; }
    var key = 'M' + Utilities.formatDate(new Date(), tz(), 'yyyy-MM');
    if (getProp(K.GUARD) === key) { Logger.log('Monthly report already sent for ' + key); return; }
    runMonthlyReport('LAST_DAY', false);
    setProp(K.GUARD, key);
  } catch (e) { logRun('monthly', 'FAILED: ' + e.message, false, ''); throw e; }
}

function sendMonthlyReportStartOfMonth() {
  try { runMonthlyReport('FIRST_DAY', false); }
  catch (e) { logRun('monthly', 'FAILED: ' + e.message, false, ''); throw e; }
}

/* ==== 4. REPORT ORCHESTRATION ============================================= */

function runWeeklyReport(manual) {
  var s = settings();
  var w = weeklyWindow();
  var data = collectActivity(s.username, w.since, w.until);
  data.window.label = 'Last 7 days';
  data.window.cover = fmtRange(w.since, w.until);
  data.window.totalDays = 7;
  data.followDelta = snapshotDelta(data.profile);
  data.status = computeStatus(data);

  var subject = weeklySubject(data);
  var html = renderWeeklyEmail(data);
  var sheetRes;
  try {
    sendReport(s, subject, html, weeklyPlainText(data));
  } catch (e) {
    sheetRes = recordReport('Weekly', false, data, subject, s.emails, 'Mail failed: ' + (e && e.message ? e.message : e));
    logRun('weekly', 'FAILED: ' + (e && e.message ? e.message : e), false, '');
    throw e;
  }

  saveSnapshot(data.profile);
  saveLastReport('Weekly', data, subject);
  logRun('weekly', subject, true, data.stats.totalActivity + ' activity item(s)');
  sheetRes = recordReport('Weekly', true, data, subject, s.emails,
    data.stats.totalActivity === 0 ? 'No update in the last 7 days' : '');
  return {
    ok: true,
    subject: subject,
    activity: data.stats.totalActivity,
    commits: data.stats.totalCommits,
    repos: data.stats.repoCount,
    to: s.emails,
    sheet: sheetRes
  };
}

function runMonthlyReport(mode, manual) {
  var s = settings();
  var w = monthlyWindow(mode || s.monthlyMode);
  var data = collectActivity(s.username, w.since, w.until);
  data.window.label = Utilities.formatDate(w.since, tz(), 'MMMM yyyy') + ' monthly report';
  data.window.cover = fmtRange(w.since, w.until);
  data.window.totalDays = Math.max(1, Math.round((w.until - w.since) / 86400000));
  data.window.monthName = Utilities.formatDate(w.since, tz(), 'MMMM yyyy');
  data.window.weeks = weekBuckets(data, w.since, w.until);
  data.followDelta = snapshotDelta(data.profile);
  data.status = computeStatus(data);
  data.mode = mode || s.monthlyMode;

  var subject = monthlySubject(data);
  var html = renderMonthlyEmail(data);
  var sheetRes;
  try {
    sendReport(s, subject, html, monthlyPlainText(data));
  } catch (e) {
    sheetRes = recordReport('Monthly', false, data, subject, s.emails, 'Mail failed: ' + (e && e.message ? e.message : e));
    logRun('monthly', 'FAILED: ' + (e && e.message ? e.message : e), false, '');
    throw e;
  }

  saveSnapshot(data.profile);
  saveLastReport('Monthly', data, subject);
  logRun('monthly', subject, true, data.stats.totalActivity + ' activity item(s)');
  sheetRes = recordReport('Monthly', true, data, subject, s.emails,
    data.stats.totalActivity === 0 ? 'No update this month' : '');
  return {
    ok: true,
    subject: subject,
    activity: data.stats.totalActivity,
    commits: data.stats.totalCommits,
    repos: data.stats.repoCount,
    to: s.emails,
    sheet: sheetRes
  };
}

function sendReport(s, subject, html, text) {
  var opts = { to: s.emails, subject: subject, htmlBody: html, body: text, name: CFG.APP_NAME };
  if (s.cc) opts.cc = s.cc;
  MailApp.sendEmail(opts);
}

/* ==== 5. WINDOWS ========================================================== */

function weeklyWindow() {
  var now = new Date();
  return { since: new Date(now.getTime() - 7 * 86400000), until: now };
}

function monthlyWindow(mode) {
  var now = new Date();
  var y = parseInt(Utilities.formatDate(now, tz(), 'yyyy'), 10);
  var m = parseInt(Utilities.formatDate(now, tz(), 'M'), 10);
  if (mode === 'FIRST_DAY') {           // runs on the 1st -> report the month that just closed
    var py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    return { since: zonedDate(py, pm, 1, 0, 0, 0), until: new Date(zonedDate(y, m, 1, 0, 0, 0).getTime() - 1000) };
  }
  return { since: zonedDate(y, m, 1, 0, 0, 0), until: now };   // LAST_DAY mode
}

function isLastDayOfMonth() {
  var now = new Date();
  var d = parseInt(Utilities.formatDate(now, tz(), 'd'), 10);
  var tomorrow = new Date(now.getTime() + 86400000);
  var nd = parseInt(Utilities.formatDate(tomorrow, tz(), 'd'), 10);
  return nd < d;   // day counter wrapped -> today is the last day
}

/* ==== 6. GITHUB DATA COLLECTION =========================================== */

function collectActivity(username, since, until) {
  var t = tz();
  var sinceMs = since.getTime(), untilMs = until.getTime();

  var prof = ghApi('/users/' + encodeURIComponent(username));
  if (prof.code === 404) throw new Error('GitHub user "' + username + '" not found.');
  if (prof.code !== 200) throw new Error('GitHub API error while loading profile (HTTP ' + prof.code + ').');
  var p = prof.data;
  var profile = {
    login: p.login, name: p.name || p.login, avatar: p.avatar_url, htmlUrl: p.html_url,
    bio: p.bio || '', followers: p.followers, following: p.following,
    publicRepos: p.public_repos, publicGists: p.public_gists, createdAt: p.created_at,
    location: p.location || '', company: p.company || ''
  };

  /* ---- repositories the user owns, newest push first ---- */
  var repoList = [];
  for (var pg = 1; pg <= CFG.MAX_REPO_LIST_PAGES; pg++) {
    var res = ghApi('/users/' + encodeURIComponent(username) + '/repos?type=owner&sort=pushed&direction=desc&per_page=100&page=' + pg);
    if (res.code !== 200 || !res.data || !res.data.length) break;
    repoList = repoList.concat(res.data);
    if (res.data.length < 100) break;
  }

  var stars = 0;
  repoList.forEach(function (r) { stars += (r.stargazers_count || 0); });

  var reposWithWork = [];
  var processed = 0;
  repoList.forEach(function (r) {
    var pushed = r.pushed_at ? new Date(r.pushed_at) : null;
    var created = r.created_at ? new Date(r.created_at) : null;
    var pushedInWindow = pushed && pushed.getTime() >= sinceMs && pushed.getTime() <= untilMs;
    var createdInWindow = created && created.getTime() >= sinceMs && created.getTime() <= untilMs;
    if (!pushedInWindow && !createdInWindow) return;
    if (processed++ >= CFG.MAX_REPOS_WITH_COMMITS) return;

    var commits = [];
    for (var cpg = 1; cpg <= CFG.MAX_COMMIT_PAGES; cpg++) {
      var q = '/repos/' + r.full_name + '/commits?author=' + encodeURIComponent(username) +
              '&since=' + encodeURIComponent(since.toISOString()) +
              '&until=' + encodeURIComponent(until.toISOString()) +
              '&per_page=100&page=' + cpg;
      var cr = ghApi(q);
      if (cr.code === 409 || cr.code === 404) break;      // empty repo / no access
      if (cr.code !== 200 || !cr.data || !cr.data.length) break;
      cr.data.forEach(function (c) {
        var login = c.author && c.author.login ? c.author.login.toLowerCase() : '';
        var d = new Date(c.commit && c.commit.author && c.commit.author.date ? c.commit.author.date : c.commit.committer.date);
        if (login && login !== username.toLowerCase()) return;
        if (d.getTime() < sinceMs || d.getTime() > untilMs) return;
        commits.push({
          sha: c.sha ? c.sha.slice(0, 7) : '',
          message: firstLine(c.commit && c.commit.message),
          at: d,
          url: c.html_url || (r.html_url + '/commit/' + (c.sha || '')),
          branch: ''
        });
      });
      if (cr.data.length < 100) break;
    }

    if (!commits.length && !createdInWindow) return;
    reposWithWork.push({
      name: r.full_name,
      shortName: r.name,
      url: r.html_url,
      description: r.description || '',
      language: r.language || '',
      stars: r.stargazers_count || 0,
      forks: r.forks_count || 0,
      private: !!r.private,
      newRepo: !!createdInWindow,
      createdAt: created,
      pushedAt: pushed,
      defaultBranch: r.default_branch || 'main',
      commits: commits.sort(function (a, b) { return b.at - a.at; }),
      commitCount: commits.length
    });
  });

  /* ---- public events (PRs, issues, releases, stars, new branches…) ---- */
  var events = [];
  for (var ep = 1; ep <= CFG.MAX_EVENT_PAGES; ep++) {
    var er = ghApi('/users/' + encodeURIComponent(username) + '/events/public?per_page=100&page=' + ep);
    if (er.code !== 200 || !er.data || !er.data.length) break;
    er.data.forEach(function (e) {
      var d = new Date(e.created_at);
      if (d.getTime() < sinceMs || d.getTime() > untilMs) return;
      if (e.type === 'PushEvent') return;               // already counted as commits
      var m = labelEvent(e);
      if (!m) return;
      events.push({ type: e.type, icon: m.icon, label: m.label, repo: e.repo ? e.repo.name : '', at: d, url: repoUrl(e.repo ? e.repo.name : '') });
    });
    if (er.data.length < 100) break;
  }

  /* ---- day buckets ---- */
  var dayMap = {};
  function bucket(d) {
    var key = Utilities.formatDate(d, t, 'yyyy-MM-dd');
    if (!dayMap[key]) {
      dayMap[key] = {
        key: key,
        label: Utilities.formatDate(d, t, 'EEEE, dd MMM yyyy'),
        shortLabel: Utilities.formatDate(d, t, 'EEE dd MMM'),
        weekday: Utilities.formatDate(d, t, 'EEEE'),
        commits: 0, events: 0, repos: {}, items: []
      };
    }
    return dayMap[key];
  }

  reposWithWork.forEach(function (r) {
    r.commits.forEach(function (c) {
      var b = bucket(c.at);
      b.commits++;
      b.repos[r.name] = (b.repos[r.name] || 0) + 1;
      b.items.push({ time: Utilities.formatDate(c.at, t, 'HH:mm'), at: c.at, repo: r.name, repoUrl: r.url, text: c.message, kind: 'commit', url: c.url });
    });
    if (r.newRepo) {
      var b2 = bucket(r.createdAt);
      b2.repos[r.name] = (b2.repos[r.name] || 0) + 1;
      b2.items.push({ time: Utilities.formatDate(r.createdAt, t, 'HH:mm'), at: r.createdAt, repo: r.name, repoUrl: r.url, text: 'New repository created', kind: 'repo', url: r.url });
    }
  });
  events.forEach(function (e) {
    var b = bucket(e.at);
    b.events++;
    b.repos[e.repo] = (b.repos[e.repo] || 0) + 1;
    b.items.push({ time: Utilities.formatDate(e.at, t, 'HH:mm'), at: e.at, repo: e.repo, repoUrl: e.url, text: e.icon + ' ' + e.label, kind: 'event', url: e.url });
  });

  var days = Object.keys(dayMap).map(function (k) { return dayMap[k]; })
    .sort(function (a, b) { return a.key < b.key ? -1 : 1; });
  days.forEach(function (d) {
    d.items.sort(function (a, b) { return a.at - b.at; });
    d.repoNames = Object.keys(d.repos);
  });

  var totalCommits = reposWithWork.reduce(function (n, r) { return n + r.commitCount; }, 0);
  var totalEvents = events.length;

  return {
    username: username,
    profile: profile,
    repos: reposWithWork.sort(function (a, b) { return b.commitCount - a.commitCount || (b.pushedAt - a.pushedAt); }),
    events: events.sort(function (a, b) { return b.at - a.at; }),
    days: days,
    newRepos: reposWithWork.filter(function (r) { return r.newRepo; }),
    stats: {
      totalCommits: totalCommits,
      totalEvents: totalEvents,
      totalActivity: totalCommits + totalEvents,
      repoCount: reposWithWork.length,
      activeDays: days.length,
      newRepoCount: reposWithWork.filter(function (r) { return r.newRepo; }).length,
      stars: stars,
      scannedRepos: repoList.length
    },
    window: { since: since, until: until },
    generatedAt: new Date()
  };
}

function labelEvent(e) {
  switch (e.type) {
    case 'PullRequestEvent': return { icon: '🔀', label: 'Pull request ' + (e.payload && e.payload.action ? e.payload.action : 'updated') + (e.payload && e.payload.pull_request ? ' — ' + firstLine(e.payload.pull_request.title) : '') };
    case 'PullRequestReviewEvent': return { icon: '👀', label: 'Reviewed a pull request' };
    case 'IssuesEvent': return { icon: '🐛', label: 'Issue ' + (e.payload && e.payload.action ? e.payload.action : 'updated') + (e.payload && e.payload.issue ? ' — ' + firstLine(e.payload.issue.title) : '') };
    case 'IssueCommentEvent': return { icon: '💬', label: 'Commented on an issue/PR' };
    case 'CreateEvent': return { icon: '🌱', label: 'Created ' + (e.payload && e.payload.ref_type ? e.payload.ref_type : 'reference') + (e.payload && e.payload.ref ? ' "' + e.payload.ref + '"' : '') };
    case 'DeleteEvent': return { icon: '🗑️', label: 'Deleted ' + (e.payload && e.payload.ref_type ? e.payload.ref_type : 'reference') + ' ' + (e.payload && e.payload.ref ? '"' + e.payload.ref + '"' : '') };
    case 'ReleaseEvent': return { icon: '🚀', label: 'Published release ' + (e.payload && e.payload.release ? e.payload.release.tag_name : '') };
    case 'ForkEvent': return { icon: '🍴', label: 'Forked a repository' };
    case 'WatchEvent': return { icon: '⭐', label: 'Starred a repository' };
    case 'PublicEvent': return { icon: '📢', label: 'Made a repository public' };
    case 'CommitCommentEvent': return { icon: '💬', label: 'Commented on a commit' };
    case 'MemberEvent': return { icon: '👥', label: 'Updated collaborators' };
    default: return null;
  }
}

/* ==== 7. STATUS / DELTAS ================================================== */

function computeStatus(data) {
  var d = data.stats.totalActivity, active = data.stats.activeDays, total = Math.max(1, data.window.totalDays);
  var ratio = active / total;
  if (d === 0) return { label: 'Inactive', color: '#cf222e', bg: '#ffebe9', ratio: 0, note: 'No update — nothing was pushed or changed in this period.' };
  if (ratio >= 0.6) return { label: 'Very active', color: '#1a7f37', bg: '#dafbe1', ratio: ratio, note: 'Worked on ' + active + ' of ' + total + ' days.' };
  if (ratio >= 0.3) return { label: 'Active', color: '#1a7f37', bg: '#dafbe1', ratio: ratio, note: 'Worked on ' + active + ' of ' + total + ' days.' };
  if (ratio >= 0.1) return { label: 'Lightly active', color: '#9a6700', bg: '#fff8c5', ratio: ratio, note: 'Worked on ' + active + ' of ' + total + ' days.' };
  return { label: 'Low activity', color: '#9a6700', bg: '#fff8c5', ratio: ratio, note: 'Worked on ' + active + ' of ' + total + ' days.' };
}

function snapshotDelta(profile) {
  var prev = null;
  try { prev = JSON.parse(getProp(K.SNAP) || 'null'); } catch (e) { prev = null; }
  if (!prev) return { has: false, followers: 0, following: 0, publicRepos: 0 };
  return {
    has: true,
    since: prev.at,
    followers: profile.followers - (prev.followers || 0),
    following: profile.following - (prev.following || 0),
    publicRepos: profile.publicRepos - (prev.publicRepos || 0)
  };
}

/** Compact copy of the newest report so the web app can mirror the mail. */
function saveLastReport(kind, data, subject) {
  try {
    var compact = {
      kind: kind,
      at: new Date().toISOString(),
      subject: subject,
      status: data.status ? data.status.label : '',
      statusColor: data.status ? data.status.color : '#57606a',
      statusBg: data.status ? data.status.bg : '#f6f8fa',
      username: data.username,
      name: data.profile ? data.profile.name : '',
      followers: data.profile ? data.profile.followers : 0,
      following: data.profile ? data.profile.following : 0,
      publicRepos: data.profile ? data.profile.publicRepos : 0,
      commits: data.stats.totalCommits,
      events: data.stats.totalEvents,
      repos: data.stats.repoCount,
      activeDays: data.stats.activeDays,
      totalDays: data.window.totalDays,
      period: data.window.cover || '',
      days: (data.days || []).slice(0, 32).map(function (d) {
        return { label: d.shortLabel, n: d.commits + d.events };
      })
    };
    setProp(K.LAST, JSON.stringify(compact));
    return compact;
  } catch (e) { return null; }
}

function readLastReport() {
  try { return JSON.parse(getProp(K.LAST) || 'null'); } catch (e) { return null; }
}

function saveSnapshot(profile) {
  setProp(K.SNAP, JSON.stringify({
    at: new Date().toISOString(),
    followers: profile.followers,
    following: profile.following,
    publicRepos: profile.publicRepos
  }));
}

/* ==== 8. SUBJECTS ========================================================= */

/* ---- e-mail theming: background follows the activity level ---- */

function emailTheme(d) {
  var quiet = !d || !d.stats || d.stats.totalActivity === 0;
  if (quiet) return { key: 'quiet', page: THEME_QUIET_PAGE, header: THEME_QUIET_HEADER };
  var ratio = d.status && d.status.ratio ? d.status.ratio : 0;
  if (ratio >= 0.3) return { key: 'active', page: THEME_ACTIVE_PAGE, header: THEME_ACTIVE_HEADER };
  return { key: 'light', page: THEME_LIGHT_PAGE, header: THEME_LIGHT_HEADER };
}

/** Per-day tint, like a GitHub contribution graph: 0 → 1 → 2-3 → 4-6 → 7+ actions. */
function dayHeat(day) {
  var n = (day.commits || 0) + (day.events || 0);
  var level;
  if (n <= 0) level = 0;
  else if (n === 1) level = 1;
  else if (n <= 3) level = 2;
  else if (n <= 6) level = 3;
  else level = 4;
  var bg = THEME_DAY_SCALE[level] || THEME_DAY_SCALE[0];
  var dark = level >= 4;
  return {
    level: level,
    bg: bg,
    fg: dark ? '#ffffff' : CO.ink,
    muted: dark ? '#c9f0d5' : CO.muted,
    link: dark ? '#d7f5dd' : CO.accent
  };
}

/* ---- subject lines: edit the wording here if you like ---- */

function weeklySubject(d) {
  if (d.stats.totalActivity === 0) {
    return 'Your GitHub account has no update since a week — kindly update it (@' + d.username + ')';
  }
  return '✅ GitHub weekly update · @' + d.username + ' · ' +
         plural(d.stats.totalCommits, 'commit') + ' in ' + plural(d.stats.repoCount, 'repo');
}

function monthlySubject(d) {
  var m = d.window.monthName || Utilities.formatDate(d.window.since, tz(), 'MMMM yyyy');
  if (d.stats.totalActivity === 0) {
    return '📊 ' + m + ' GitHub report · @' + d.username + ' · no updates this month';
  }
  return '📊 ' + m + ' GitHub report · @' + d.username + ' · ' +
         plural(d.stats.totalCommits, 'commit') + ' · ' + plural(d.stats.repoCount, 'repo');
}

/* ==== 9. EMAIL RENDERING (HTML) ========================================== */

var CO = { ink: '#0b1220', muted: '#57606a', line: '#d0d7de', soft: '#f6f8fa', accent: '#0969da', green: '#1a7f37', red: '#cf222e', amber: '#9a6700' };

function shell(title, subtitle, inner, preheader, theme) {
  theme = theme || { page: CO.soft, header: '#0d1117' };
  return '' +
  '<div style="background:' + theme.page + ';padding:24px 12px;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:' + CO.ink + '">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0">' + esc(preheader || '') + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:760px;margin:0 auto">' +
      '<tr><td style="background:' + theme.header + ';border-radius:14px 14px 0 0;padding:20px 24px">' +
        '<div style="font:600 12px/1.2 -apple-system,Segoe UI,Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#8b949e">' + esc(CFG.APP_NAME) + '</div>' +
        '<div style="font:700 22px/1.35 -apple-system,Segoe UI,Arial,sans-serif;color:#ffffff;margin-top:6px">' + title + '</div>' +
        '<div style="font:400 13px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#8b949e;margin-top:4px">' + subtitle + '</div>' +
      '</td></tr>' +
      '<tr><td style="background:#ffffff;border:1px solid ' + CO.line + ';border-top:none;border-radius:0 0 14px 14px;padding:24px">' + inner + '</td></tr>' +
      '<tr><td style="padding:14px 6px 0;font:400 11px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#8b949e;text-align:center">' +
        'Generated ' + esc(Utilities.formatDate(new Date(), tz(), 'EEE, dd MMM yyyy · HH:mm')) + ' ' + esc(tz()) +
        ' · GitHub Update Automation v' + CFG.VERSION +
      '</td></tr>' +
    '</table>' +
  '</div>';
}

function profileCard(d) {
  var p = d.profile, f = d.followDelta || { has: false };
  var cells = [
    ['Followers', fmtNum(p.followers) + deltaBadge(f.has ? f.followers : null)],
    ['Following', fmtNum(p.following) + deltaBadge(f.has ? f.following : null)],
    ['Public repos', fmtNum(p.publicRepos) + deltaBadge(f.has ? f.publicRepos : null)],
    ['Stars earned', fmtNum(d.stats.stars)]
  ];
  var out = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px"><tr>' +
    '<td style="padding:0 0 14px">' +
      '<div style="font:700 17px/1.3 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + esc(p.name) +
      ' <span style="font-weight:400;color:' + CO.muted + '">@' + esc(p.login) + '</span></div>' +
      '<div style="font:400 13px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + ';margin-top:2px">' +
        '<a href="' + esc(p.htmlUrl) + '" style="color:' + CO.accent + ';text-decoration:none">' + esc(p.htmlUrl) + '</a>' +
        (p.location ? ' · ' + esc(p.location) : '') +
        (p.bio ? '<br>' + esc(p.bio) : '') +
      '</div>' +
    '</td></tr></table>';

  out += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:8px 0;margin:0 -8px 18px"><tr>';
  cells.forEach(function (c) {
    out += '<td width="25%" style="background:' + CO.soft + ';border:1px solid ' + CO.line + ';border-radius:10px;padding:10px 12px;vertical-align:top">' +
      '<div style="font:600 10px/1.3 -apple-system,Segoe UI,Arial,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:' + CO.muted + '">' + c[0] + '</div>' +
      '<div style="font:700 20px/1.35 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + c[1] + '</div>' +
    '</td>';
  });
  out += '</tr></table>';
  return out;
}

function deltaBadge(n) {
  if (n === null || n === undefined || n === 0) return '';
  var up = n > 0;
  return ' <span style="font:600 11px/1.2 -apple-system,Segoe UI,Arial,sans-serif;color:' + (up ? CO.green : CO.red) + '">' +
    (up ? '▲ +' : '▼ ') + n + '</span>';
}

function statusPill(status) {
  return '<span style="display:inline-block;background:' + status.bg + ';color:' + status.color +
    ';font:600 11px/1.2 -apple-system,Segoe UI,Arial,sans-serif;letter-spacing:.05em;text-transform:uppercase;padding:4px 10px;border-radius:999px">' +
    esc(status.label) + '</span>';
}

function statRow(pairs) {
  var out = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:8px 0;margin:0 -8px 18px"><tr>';
  pairs.forEach(function (p) {
    out += '<td style="background:#ffffff;border:1px solid ' + CO.line + ';border-radius:10px;padding:10px 12px;vertical-align:top">' +
      '<div style="font:600 10px/1.3 -apple-system,Segoe UI,Arial,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:' + CO.muted + '">' + p[0] + '</div>' +
      '<div style="font:700 19px/1.35 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + p[1] + '</div>' +
    '</td>';
  });
  return out + '</tr></table>';
}

function h2(text, extra) {
  return '<div style="font:700 13px/1.3 -apple-system,Segoe UI,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:' + CO.muted +
    ';margin:22px 0 10px;padding-top:14px;border-top:1px solid ' + CO.line + '">' + text + (extra ? ' <span style="text-transform:none;letter-spacing:0;font-weight:400">' + extra + '</span>' : '') + '</div>';
}

/* ---------- weekly e-mail ---------- */

function renderWeeklyEmail(d) {
  var inner = '';
  if (d.stats.totalActivity === 0) {
    inner +=
      '<div style="border:1px solid #f2c94c;background:#fff1cc;border-radius:12px;padding:18px 20px;margin-bottom:18px">' +
        '<div style="font:700 16px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:#8a4b00">⚠️ Your GitHub account has no update since a week</div>' +
        '<div style="font:400 14px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#7a4a00;margin-top:6px">' +
          'No commit, pull request, issue, release or new repository was recorded for <b>@' + esc(d.username) + '</b> between ' +
          esc(d.window.cover) + '.<br><b>Kindly update it.</b>' +
        '</div>' +
        '<div style="font:400 13px/1.7 -apple-system,Segoe UI,Arial,sans-serif;color:#7a4a00;margin-top:10px">' +
          'A green contribution graph is your public proof of work. A few ideas for this week: push even a small commit to one repo, ' +
          'open or close an issue, write a README, ship notes for what you learned, or start the next milestone of your current project.' +
        '</div>' +
      '</div>';
  } else {
    inner +=
      '<div style="border:1px solid #b7e4c0;background:#dafbe1;border-radius:12px;padding:16px 20px;margin-bottom:18px">' +
        '<div style="font:700 16px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.green + '">Keep the streak alive — you were active this week 🎉</div>' +
        '<div style="font:400 14px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#116329;margin-top:6px">' +
          '<b>' + d.stats.totalCommits + '</b> commit(s) and <b>' + d.stats.totalEvents + '</b> other event(s) across <b>' +
          d.stats.repoCount + '</b> repo(s), on <b>' + d.stats.activeDays + '</b> day(s) of the last 7.' +
        '</div>' +
      '</div>';
  }

  inner += profileCard(d);

  inner += h2('This week at a glance');
  inner += statRow([
    ['Commits', fmtNum(d.stats.totalCommits)],
    ['Repos touched', fmtNum(d.stats.repoCount)],
    ['Active days', d.stats.activeDays + ' / 7'],
    ['New repos', fmtNum(d.stats.newRepoCount)]
  ]);

  inner += h2('Was anything updated?', statusPill(d.status));
  inner += '<div style="font:400 14px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + ';margin-bottom:12px">' +
    (d.stats.totalActivity === 0
      ? '<b style="color:' + CO.red + '">No changes in the entire week.</b> ' + esc(d.status.note)
      : '<b style="color:' + CO.green + '">Yes — changes were pushed</b> on ' + d.stats.activeDays + ' day(s). ' + esc(d.status.note)) +
    '</div>';

  if (d.days.length) {
    inner += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ' + CO.line + ';border-radius:10px;border-collapse:separate;overflow:hidden">';
    d.days.forEach(function (day) {
      var heat = dayHeat(day);
      inner += '<tr style="background:' + heat.bg + '">' +
        '<td style="padding:10px 12px;border-bottom:1px solid ' + CO.line + ';font:600 13px/1.45 -apple-system,Segoe UI,Arial,sans-serif;color:' + heat.fg + ';white-space:nowrap;vertical-align:top">' +
          esc(day.label) +
          '<div style="font:400 11px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + heat.muted + '">' + day.commits + ' commit(s) · ' + day.events + ' event(s)</div>' +
        '</td>' +
        '<td style="padding:10px 12px;border-bottom:1px solid ' + CO.line + ';font:400 13px/1.55 -apple-system,Segoe UI,Arial,sans-serif;color:' + heat.fg + '">' +
          day.items.map(function (it) {
            return '<div style="margin:1px 0"><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:' + heat.muted + '">' + esc(it.time) + '</span> · ' +
              '<a href="' + esc(it.repoUrl) + '" style="color:' + heat.link + ';text-decoration:none;font-weight:600">' + esc(it.repo) + '</a> — ' + esc(it.text) + '</div>';
          }).join('') +
        '</td></tr>';
    });
    inner += '</table>';
  }

  if (d.repos.length) {
    inner += h2('Repositories updated');
    inner += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0 6px">';
    d.repos.forEach(function (r) {
      var latest = r.commits[0];
      inner += '<tr><td style="background:' + CO.soft + ';border:1px solid ' + CO.line + ';border-radius:10px;padding:10px 12px">' +
        '<a href="' + esc(r.url) + '" style="font:700 14px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.accent + ';text-decoration:none">' + esc(r.name) + '</a>' +
        (r.newRepo ? ' <span style="font:600 10px/1.2 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.green + ';background:#dafbe1;padding:2px 7px;border-radius:999px">NEW</span>' : '') +
        (r.language ? ' <span style="font:400 11px/1.2 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + '">· ' + esc(r.language) + '</span>' : '') +
        '<div style="font:400 12px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + ';margin-top:3px">' +
          r.commitCount + ' commit(s)' + (latest ? ' · last: ' + esc(latest.message) : '') +
        '</div>' +
      '</td></tr>';
    });
    inner += '</table>';
  }

  if (d.events.length) {
    inner += h2('Other activity', d.events.length + ' event(s)');
    inner += '<div style="font:400 13px/1.75 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' +
      d.events.slice(0, 20).map(function (e) {
        return '<div><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:' + CO.muted + '">' +
          esc(Utilities.formatDate(e.at, tz(), 'dd MMM HH:mm')) + '</span> · ' + esc(e.icon + ' ' + e.label) +
          (e.repo ? ' · <b>' + esc(e.repo) + '</b>' : '') + '</div>';
      }).join('') + '</div>';
  }

  return shell(
    d.stats.totalActivity === 0 ? '⚠️ No update this week' : '✅ Weekly GitHub update',
    esc(d.window.cover) + ' · ' + d.stats.totalCommits + ' commits · ' + d.stats.repoCount + ' repos · ' + d.stats.activeDays + ' active days',
    inner,
    d.stats.totalActivity === 0 ? 'Your GitHub account has no update since a week. Kindly update it.' : 'Your weekly GitHub activity report.',
    emailTheme(d)
  );
}

/* ---------- monthly e-mail ---------- */

function renderMonthlyEmail(d) {
  var inner = '';

  inner +=
    '<div style="border:1px solid ' + (d.stats.totalActivity ? '#b7e4c0' : '#ffb3ad') + ';background:' + (d.stats.totalActivity ? '#dafbe1' : '#ffebe9') +
    ';border-radius:12px;padding:18px 20px;margin-bottom:18px">' +
      '<div style="font:700 16px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + (d.stats.totalActivity ? CO.green : CO.red) + '">' +
        esc(d.window.monthName) + ' — monthly summary</div>' +
      '<div style="font:400 14px/1.65 -apple-system,Segoe UI,Arial,sans-serif;color:' + (d.stats.totalActivity ? '#116329' : '#82071e') + ';margin-top:6px">' +
        (d.stats.totalActivity
          ? 'You recorded <b>' + d.stats.totalCommits + '</b> commit(s) and <b>' + d.stats.totalEvents + '</b> other event(s) in <b>' +
            d.stats.repoCount + '</b> repositor' + (d.stats.repoCount === 1 ? 'y' : 'ies') + ', spread over <b>' + d.stats.activeDays +
            '</b> of ' + d.window.totalDays + ' days. Status: <b>' + esc(d.status.label) + '</b>.'
          : 'Your GitHub account has no update this month. Kindly update it — even one commit a week keeps the graph alive.') +
        '<br>Period: ' + esc(d.window.cover) + '. Status: ' + esc(d.status.label) + ' (' + esc(d.status.note) + ').' +
      '</div>' +
    '</div>';

  inner += profileCard(d);

  inner += h2('Overall report', statusPill(d.status));
  inner += statRow([
    ['Total commits', fmtNum(d.stats.totalCommits)],
    ['Total updates', fmtNum(d.stats.totalActivity)],
    ['Repos touched', fmtNum(d.stats.repoCount)],
    ['Active days', d.stats.activeDays + ' / ' + d.window.totalDays]
  ]);
  inner += statRow([
    ['New repos', fmtNum(d.stats.newRepoCount)],
    ['Other events', fmtNum(d.stats.totalEvents)],
    ['Followers', fmtNum(d.profile.followers) + deltaBadge(d.followDelta && d.followDelta.has ? d.followDelta.followers : null)],
    ['Stars earned', fmtNum(d.stats.stars)]
  ]);

  /* per-week */
  if (d.window.weeks && d.window.weeks.length) {
    inner += h2('Week by week');
    inner += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ' + CO.line + ';border-radius:10px;border-collapse:separate;overflow:hidden">' +
      '<tr style="background:' + CO.soft + '">' +
        '<td style="padding:8px 12px;font:600 11px/1.3 -apple-system,Segoe UI,Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:' + CO.muted + '">Week</td>' +
        '<td style="padding:8px 12px;font:600 11px/1.3 -apple-system,Segoe UI,Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:' + CO.muted + '">Commits</td>' +
        '<td style="padding:8px 12px;font:600 11px/1.3 -apple-system,Segoe UI,Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:' + CO.muted + '">Events</td>' +
        '<td style="padding:8px 12px;font:600 11px/1.3 -apple-system,Segoe UI,Arial,sans-serif;text-transform:uppercase;letter-spacing:.06em;color:' + CO.muted + '">Repos</td>' +
      '</tr>';
    d.window.weeks.forEach(function (w, i) {
      inner += '<tr' + (i % 2 ? ' style="background:' + CO.soft + '"' : '') + '>' +
        '<td style="padding:8px 12px;border-top:1px solid ' + CO.line + ';font:400 13px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + esc(w.label) + '</td>' +
        '<td style="padding:8px 12px;border-top:1px solid ' + CO.line + ';font:600 13px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + (w.commits ? CO.ink : CO.muted) + '">' + w.commits + '</td>' +
        '<td style="padding:8px 12px;border-top:1px solid ' + CO.line + ';font:400 13px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + w.events + '</td>' +
        '<td style="padding:8px 12px;border-top:1px solid ' + CO.line + ';font:400 13px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + w.repos + '</td>' +
      '</tr>';
    });
    inner += '</table>';
  }

  /* per repo */
  inner += h2('Detail — repository by repository');
  if (!d.repos.length) {
    inner += '<div style="font:400 14px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + ';padding:12px;border:1px dashed ' + CO.line + ';border-radius:10px">No repository received any update in this period.</div>';
  } else {
    inner += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0 8px">';
    d.repos.forEach(function (r) {
      inner += '<tr><td style="border:1px solid ' + CO.line + ';border-radius:10px;padding:12px 14px">' +
        '<div style="font:700 14px/1.4 -apple-system,Segoe UI,Arial,sans-serif">' +
          '<a href="' + esc(r.url) + '" style="color:' + CO.accent + ';text-decoration:none">' + esc(r.name) + '</a>' +
          (r.newRepo ? ' <span style="font:600 10px/1.2 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.green + ';background:#dafbe1;padding:2px 7px;border-radius:999px">NEW</span>' : '') +
          '<span style="float:right;font:600 13px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + r.commitCount + ' commit(s)</span>' +
        '</div>' +
        '<div style="font:400 12px/1.55 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + ';margin-top:4px">' +
          (r.language ? esc(r.language) + ' · ' : '') + '★ ' + r.stars + ' · ⑂ ' + r.forks +
          ' · last push ' + esc(Utilities.formatDate(r.pushedAt, tz(), 'dd MMM yyyy HH:mm')) +
        '</div>' +
        (r.commits.length ? '<div style="margin-top:8px;border-top:1px dashed ' + CO.line + ';padding-top:8px;font:400 12px/1.7 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' +
          r.commits.slice(0, 12).map(function (c) {
            return '<div><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:' + CO.muted + '">' +
              esc(Utilities.formatDate(c.at, tz(), 'dd MMM HH:mm')) + ' · ' + esc(c.sha) + '</span> — ' + esc(c.message) + '</div>';
          }).join('') +
          (r.commits.length > 12 ? '<div style="color:' + CO.muted + '">… and ' + (r.commits.length - 12) + ' more commit(s)</div>' : '') +
        '</div>' : '') +
      '</td></tr>';
    });
    inner += '</table>';
  }

  /* per day */
  inner += h2('Detail — day by day');
  if (!d.days.length) {
    inner += '<div style="font:400 14px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + ';padding:12px;border:1px dashed ' + CO.line + ';border-radius:10px">No active days in this month.</div>';
  } else {
    inner += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ' + CO.line + ';border-radius:10px;border-collapse:separate;overflow:hidden">';
    d.days.forEach(function (day) {
      var heat = dayHeat(day);
      inner += '<tr style="background:' + heat.bg + '">' +
        '<td style="padding:8px 12px;border-bottom:1px solid ' + CO.line + ';font:600 12px/1.45 -apple-system,Segoe UI,Arial,sans-serif;color:' + heat.fg + ';white-space:nowrap;vertical-align:top">' +
          esc(day.label) +
          '<div style="font:400 11px/1.4 -apple-system,Segoe UI,Arial,sans-serif;color:' + heat.muted + '">' + day.commits + ' commit(s) · ' + day.events + ' event(s)</div>' +
        '</td>' +
        '<td style="padding:8px 12px;border-bottom:1px solid ' + CO.line + ';font:400 12px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:' + heat.fg + '">' +
          day.repoNames.map(function (n) { return '<span style="display:inline-block;background:' + heat.bg + ';border:1px solid ' + (heat.level >= 4 ? '#1a7f37' : CO.line) + ';border-radius:999px;padding:1px 8px;margin:1px 4px 1px 0;font-size:11px;color:' + heat.fg + '">' + esc(n) + '</span>'; }).join('') +
          '<div style="color:' + heat.muted + ';margin-top:3px">' + esc(day.items.slice(0, 4).map(function (it) { return it.time + ' ' + it.text; }).join(' · ')) +
          (day.items.length > 4 ? ' · …' : '') + '</div>' +
        '</td></tr>';
    });
    inner += '</table>';
  }

  if (d.events.length) {
    inner += h2('Other activity', d.events.length + ' event(s)');
    inner += '<div style="font:400 13px/1.75 -apple-system,Segoe UI,Arial,sans-serif">' +
      d.events.slice(0, 30).map(function (e) {
        return '<div><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:' + CO.muted + '">' +
          esc(Utilities.formatDate(e.at, tz(), 'dd MMM HH:mm')) + '</span> · ' + esc(e.icon + ' ' + e.label) +
          (e.repo ? ' · <b>' + esc(e.repo) + '</b>' : '') + '</div>';
      }).join('') + '</div>';
  }

  /* final verdict */
  inner += h2('Final report');
  inner += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;border-spacing:0 6px">' +
    verdictRow('Month', d.window.monthName) +
    verdictRow('Total updates', d.stats.totalActivity + ' (' + d.stats.totalCommits + ' commits + ' + d.stats.totalEvents + ' events)') +
    verdictRow('Repositories touched', d.stats.repoCount + (d.stats.newRepoCount ? ' (including ' + d.stats.newRepoCount + ' new)' : '')) +
    verdictRow('Most active repo', d.repos.length ? d.repos[0].name + ' — ' + d.repos[0].commitCount + ' commit(s)' : '—') +
    verdictRow('Most active day', mostActiveDay(d)) +
    verdictRow('Status', '<span style="color:' + d.status.color + ';font-weight:700">' + esc(d.status.label) + '</span> — ' + esc(d.status.note)) +
    verdictRow('Followers / Following', d.profile.followers + ' / ' + d.profile.following) +
  '</table>';

  return shell(
    '📊 ' + esc(d.window.monthName) + ' GitHub report',
    esc(d.window.cover) + ' · ' + d.stats.totalActivity + ' updates · ' + d.stats.repoCount + ' repos · ' + esc(d.status.label),
    inner,
    'Monthly GitHub report for @' + d.username,
    emailTheme(d)
  );
}

function verdictRow(k, v) {
  return '<tr>' +
    '<td width="38%" style="padding:8px 12px;background:' + CO.soft + ';border:1px solid ' + CO.line + ';border-radius:8px 0 0 8px;font:600 12px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.muted + '">' + k + '</td>' +
    '<td style="padding:8px 12px;background:#ffffff;border:1px solid ' + CO.line + ';border-left:none;border-radius:0 8px 8px 0;font:400 13px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:' + CO.ink + '">' + v + '</td>' +
  '</tr>';
}

function mostActiveDay(d) {
  if (!d.days.length) return '—';
  var best = d.days.slice().sort(function (a, b) { return (b.commits + b.events) - (a.commits + a.events); })[0];
  return esc(best.label) + ' (' + (best.commits + best.events) + ' update(s))';
}

/* ---------- plain-text fallbacks ---------- */

function weeklyPlainText(d) {
  var L = [];
  L.push(CFG.APP_NAME + ' — weekly report');
  L.push(d.window.cover);
  L.push('');
  if (d.stats.totalActivity === 0) {
    L.push('Your GitHub account has no update since a week.');
    L.push('Kindly update it.');
    L.push('');
  }
  L.push('Name: ' + d.profile.name);
  L.push('Username: @' + d.profile.login);
  L.push('Followers: ' + d.profile.followers + '   Following: ' + d.profile.following + '   Public repos: ' + d.profile.publicRepos);
  L.push('Commits: ' + d.stats.totalCommits + '   Repos: ' + d.stats.repoCount + '   Active days: ' + d.stats.activeDays + '/7');
  L.push('Status: ' + d.status.label);
  L.push('');
  if (d.days.length) {
    L.push('CHANGES BY DAY');
    d.days.forEach(function (day) {
      L.push('- ' + day.label + ' (' + day.commits + ' commits, ' + day.events + ' events)');
      day.items.slice(0, 8).forEach(function (it) { L.push('    ' + it.time + '  ' + it.repo + '  ' + it.text); });
    });
  } else {
    L.push('No changes in the entire week.');
  }
  if (d.repos.length) {
    L.push('');
    L.push('REPOS UPDATED');
    d.repos.forEach(function (r) { L.push('- ' + r.name + ' (' + r.commitCount + ' commits)' + (r.newRepo ? ' [NEW]' : '')); });
  }
  return L.join('\n');
}

function monthlyPlainText(d) {
  var L = [];
  L.push(CFG.APP_NAME + ' — monthly report');
  L.push(d.window.monthName + '  (' + d.window.cover + ')');
  L.push('');
  L.push('OVERALL');
  L.push('Name: ' + d.profile.name + '  (@' + d.profile.login + ')');
  L.push('Followers: ' + d.profile.followers + '   Following: ' + d.profile.following + '   Public repos: ' + d.profile.publicRepos);
  L.push('Total updates: ' + d.stats.totalActivity + '  (' + d.stats.totalCommits + ' commits + ' + d.stats.totalEvents + ' events)');
  L.push('Repos touched: ' + d.stats.repoCount + '   New repos: ' + d.stats.newRepoCount);
  L.push('Active days: ' + d.stats.activeDays + ' / ' + d.window.totalDays);
  L.push('Status: ' + d.status.label + ' — ' + d.status.note);
  L.push('');
  L.push('DETAIL BY REPO');
  if (!d.repos.length) L.push('- none');
  d.repos.forEach(function (r) {
    L.push('- ' + r.name + ': ' + r.commitCount + ' commits' + (r.newRepo ? ' [NEW]' : ''));
    r.commits.slice(0, 10).forEach(function (c) { L.push('    ' + Utilities.formatDate(c.at, tz(), 'dd MMM HH:mm') + '  ' + c.sha + '  ' + c.message); });
  });
  L.push('');
  L.push('DETAIL BY DAY');
  if (!d.days.length) L.push('- none');
  d.days.forEach(function (day) {
    L.push('- ' + day.label + ': ' + day.commits + ' commits, ' + day.events + ' events — ' + day.repoNames.join(', '));
  });
  return L.join('\n');
}

/* ==== 10. GOOGLE SHEET LOG =============================================== */
/*  Every time a mail is sent (weekly / monthly / test) or a run fails, a row is
    appended to a tab named after the month, e.g. "Dec-2026".
    Set the spreadsheet below — nothing else to configure.                 */

/* configured in section 1 at the top of this file (MY_SHEET_ID, MY_TAB_FORMAT, …) */
var SHEET = {
  ID: MY_SHEET_ID,
  TAB_FORMAT: MY_TAB_FORMAT,
  SUMMARY_TAB: MY_SUMMARY_TAB,
  HEADER_BG: MY_HEADER_BG,
  HEADER_FG: MY_HEADER_FG
};

var SHEET_HEADERS = [
  'Timestamp', 'Month', 'Report type', 'Delivery', 'Activity status',
  'Subject', 'Recipients', 'Name', 'Username', 'Followers', 'Following', 'Public repos',
  'Period', 'Commits', 'Other events', 'Total updates', 'Repos touched', 'Active days',
  'Top repo', 'Top day', 'Note'
];

/** Spreadsheet id: the constant wins, Script Property is the fallback. */
function logSheetId() {
  return (SHEET.ID && String(SHEET.ID).trim()) || getProp(K.SHEET_ID, '');
}

/** Run once from the editor: setLogSheetId('1AbC...xyz') */
function setLogSheetId(id) {
  var v = String(id || '').trim();
  if (!v) throw new Error('Pass the spreadsheet id, e.g. setLogSheetId("1AbC...")');
  if (!/^[A-Za-z0-9_-]{20,}$/.test(v)) throw new Error('That does not look like a spreadsheet id: ' + v);
  var ss = SpreadsheetApp.openById(v);           // throws early if you cannot access it
  setProp(K.SHEET_ID, v);
  var url = setupLogSheet();
  return 'Sheet log enabled: ' + ss.getName() + ' -> ' + url;
}

/** Run once (or after setLogSheetId): creates this month's tab + the Summary tab. */
function setupLogSheet() {
  var id = logSheetId();
  if (!id) throw new Error('No spreadsheet id set. Put it in SHEET.ID at the top of code.gs, or run setLogSheetId("…").');
  var ss = SpreadsheetApp.openById(id);
  var tab = Utilities.formatDate(new Date(), tz(), SHEET.TAB_FORMAT);
  if (!ss.getSheetByName(tab)) createMonthTab(ss, tab);
  if (SHEET.SUMMARY_TAB) refreshSummary(ss);
  return ss.getUrl();
}

/** Writes one row into the sheet. Never throws — a broken sheet must not stop the mail. */
function recordReport(kind, ok, data, subject, recipients, note) {
  var id = logSheetId();
  if (!id) return { ok: false, skipped: true, message: 'No spreadsheet id configured.' };

  try {
    var t = tz();
    var now = new Date();
    var ss = SpreadsheetApp.openById(id);
    var tab = Utilities.formatDate(now, t, SHEET.TAB_FORMAT);
    var sh = ss.getSheetByName(tab) || createMonthTab(ss, tab);

    var d = data || null;
    var p = d ? d.profile : null;
    var st = d && d.stats ? d.stats : null;
    var win = d && d.window ? d.window : null;

    var row = [
      Utilities.formatDate(now, t, 'dd MMM yyyy HH:mm:ss'),
      tab,
      kind,                                                        // Weekly / Monthly / Test
      ok ? 'Sent' : 'Failed',
      d && d.status ? d.status.label : '—',
      subject || '',
      recipients || '',
      p ? p.name : '',
      p ? '@' + p.login : '',
      p ? p.followers : '',
      p ? p.following : '',
      p ? p.publicRepos : '',
      win ? (win.cover || '') : '',
      st ? st.totalCommits : '',
      st ? st.totalEvents : '',
      st ? st.totalActivity : '',
      st ? st.repoCount : '',
      st ? st.activeDays : '',
      d && d.repos && d.repos.length ? d.repos[0].name : '',
      d && d.days && d.days.length ? d.days.slice().sort(function (a, b) { return (b.commits + b.events) - (a.commits + a.events); })[0].label : '',
      note || ''
    ];

    sh.appendRow(row);
    styleSheetRow(sh, ok);
    try {   // tab colour mirrors the mail theme: green = active, yellow = quiet
      if (sh.setTabColor) {
        sh.setTabColor(d && d.stats && d.stats.totalActivity === 0 ? THEME_QUIET_HEADER : THEME_ACTIVE_HEADER);
      }
    } catch (ignore) {}

    if (SHEET.SUMMARY_TAB) refreshSummary(ss);
    return { ok: true, tab: tab, row: sh.getLastRow() };
  } catch (e) {
    logRun('sheet', 'Sheet log failed: ' + (e && e.message ? e.message : e), false, '');
    Logger.log('Sheet log failed: ' + (e && e.message ? e.message : e));
    return { ok: false, message: (e && e.message ? e.message : String(e)) };
  }
}

function createMonthTab(ss, name) {
  var sh = ss.insertSheet(name);
  var hr = sh.getRange(1, 1, 1, SHEET_HEADERS.length);
  hr.setValues([SHEET_HEADERS]).setFontWeight('bold')
    .setBackground(SHEET.HEADER_BG).setFontColor(SHEET.HEADER_FG)
    .setVerticalAlignment('middle');
  sh.setRowHeight(1, 28);
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
  for (var c = 1; c <= SHEET_HEADERS.length; c++) sh.setColumnWidth(c, c === 1 ? 150 : 120);
  sh.setColumnWidth(6, 320);   // Subject
  sh.setColumnWidth(7, 200);   // Recipients
  return sh;
}

function styleSheetRow(sh, ok) {
  var last = sh.getLastRow();
  if (last < 2) return;
  var delivery = sh.getRange(last, 4);
  delivery.setFontWeight('bold').setFontColor(ok ? '#1a7f37' : '#cf222e');
  sh.getRange(last, 5).setFontColor(ok ? '#1a7f37' : '#cf222e').setFontWeight('bold');
  sh.getRange(last, SHEET_HEADERS.length).setWrap(true).setFontColor('#57606a');
  sh.getRange(last, 1, 1, SHEET_HEADERS.length).setVerticalAlignment('top');
}

/** Rebuilds the optional "Summary" tab: one line per month + a TOTAL line. */
function refreshSummary(ss) {
  var t = tz();
  var tabs = ss.getSheets().filter(function (sh) {
    return sh.getName() !== 'Summary' && /^[A-Za-z]{3}-\d{4}$/.test(sh.getName());
  });
  if (!tabs.length) return;

  var rows = [['Month', 'Weekly mails', 'Monthly mails', 'Test mails', 'Failed', 'Total mails',
               'Commits', 'Other events', 'Total updates', 'Repos touched', 'Active days']];
  var total = ['TOTAL', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  tabs.sort(function (a, b) { return tabStamp(a.getName()) - tabStamp(b.getName()); });

  tabs.forEach(function (sh) {
    var values = sh.getDataRange().getValues();
    var r = [sh.getName(), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (var i = 1; i < values.length; i++) {
      var v = values[i];
      if (!v || !v[0]) continue;
      var kind = String(v[2] || '');
      var delivery = String(v[3] || '');
      if (kind === 'Weekly') r[1]++;
      else if (kind === 'Monthly') r[2]++;
      else if (kind === 'Test') r[3]++;
      if (delivery === 'Failed') r[4]++;
      if (delivery === 'Sent') r[5]++;
      r[6] += num(v[13]); r[7] += num(v[14]); r[8] += num(v[15]);
      r[9] += num(v[16]); r[10] += num(v[17]);
    }
    for (var k = 1; k < r.length; k++) total[k] += r[k];
    rows.push(r);
  });

  rows.push(total);

  var sum = ss.getSheetByName('Summary');
  if (!sum) sum = ss.insertSheet('Summary', 0);
  sum.clear();
  var rng = sum.getRange(1, 1, rows.length, rows[0].length);
  rng.setValues(rows);
  sum.getRange(1, 1, 1, rows[0].length).setFontWeight('bold')
     .setBackground(SHEET.HEADER_BG).setFontColor(SHEET.HEADER_FG);
  sum.getRange(rows.length, 1, 1, rows[0].length).setFontWeight('bold').setBackground('#f6f8fa');
  sum.setFrozenRows(1);
  sum.setColumnWidth(1, 140);
  sum.getRange(1, 1, rows.length, rows[0].length).setHorizontalAlignment('left');
}

function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }

function tabStamp(name) {
  var MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  var m = String(name).match(/^([A-Za-z]{3})-(\d{4})$/);
  if (!m) return 0;
  return Number(m[2]) * 12 + (MON[m[1].toUpperCase()] !== undefined ? MON[m[1].toUpperCase()] : 0);
}

/** Run from the editor to prove the sheet wiring works. */
function testSheetLog() {
  var r = recordReport('Test', true, null, 'Manual sheet test', settings().emails, 'Written by testSheetLog()');
  if (!r.ok && !r.skipped) throw new Error('Sheet log failed: ' + r.message);
  if (r.skipped) throw new Error('Sheet log is not configured yet — set SHEET.ID or run setLogSheetId("…").');
  return 'Row written to tab "' + r.tab + '" (row ' + r.row + ').';
}

/* ==== 11. GITHUB API ====================================================== */

function ghApi(path, opts) {
  opts = opts || {};
  var token = opts.token || getProp(K.TOKEN);
  var url = path.indexOf('http') === 0 ? path : CFG.API + path;
  var headers = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': CFG.UA,
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) headers.Authorization = 'Bearer ' + token;

  var resp, code = 0, text = '';
  for (var attempt = 0; attempt < 3; attempt++) {
    resp = UrlFetchApp.fetch(url, { method: 'get', headers: headers, muteHttpExceptions: true, followRedirects: true });
    code = resp.getResponseCode();
    text = resp.getContentText() || '';
    if (code !== 500 && code !== 502 && code !== 503 && code !== 504) break;
    Utilities.sleep(1200);
  }

  var data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  var h = {};
  try { h = resp.getAllHeaders() || {}; } catch (e) { h = {}; }

  var message = data && data.message ? data.message : '';
  if ((code === 403 || code === 429) && String(message).toLowerCase().indexOf('rate limit') > -1) {
    var reset = h['X-RateLimit-Reset'] || h['x-ratelimit-reset'];
    var when = reset ? Utilities.formatDate(new Date(Number(reset) * 1000), tz(), 'dd MMM HH:mm') : 'shortly';
    throw new Error('GitHub API rate limit reached. It resets at ' + when + ' (' + tz() + '). Try again later.');
  }
  return { code: code, data: data, headers: h, message: message };
}

/* ==== 12. UTILITIES ======================================================= */

function settings() {
  return {
    username: getProp(K.USER),
    emails: getProp(K.EMAILS),
    cc: getProp(K.CC),
    timezone: getProp(K.TZ, DEFAULT_TIMEZONE),
    weeklyDay: getProp(K.WDAY, DEFAULT_WEEKLY_DAY),
    weeklyHour: parseInt(getProp(K.WHOUR, String(DEFAULT_WEEKLY_HOUR)), 10),
    monthlyMode: getProp(K.MMODE, DEFAULT_MONTHLY_MODE),
    monthlyHour: parseInt(getProp(K.MHOUR, String(DEFAULT_MONTHLY_HOUR)), 10)
  };
}

function ensureConfigured() {
  var s = settings();
  if (!s.username) throw new Error('No GitHub username configured. Open the web app and press "Save & verify" first.');
  if (!getProp(K.TOKEN)) throw new Error('No GitHub token configured. Open the web app and press "Save & verify" first.');
  if (!s.emails) throw new Error('No report e-mail configured. Open the web app and press "Save & verify" first.');
}

function tz() { return getProp(K.TZ, DEFAULT_TIMEZONE) || DEFAULT_TIMEZONE; }

function getProp(key, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  if (v === null || v === undefined || v === '') return fallback === undefined ? '' : fallback;
  return v;
}
function setProp(key, value) { PropertiesService.getScriptProperties().setProperty(key, String(value)); }
function setProps(obj) { PropertiesService.getScriptProperties().setProperties(obj, false); }
function buildMap(pairs) { var o = {}; pairs.forEach(function (p) { o[p[0]] = p[1]; }); return o; }

function zonedDate(y, m, d, h, mi, s) {
  var naive = Date.UTC(y, m - 1, d, h, mi, s);
  var guess = naive;
  for (var i = 0; i < 2; i++) guess = naive - tzOffsetMs(new Date(guess));
  return new Date(guess);
}
function tzOffsetMs(date) {
  var s = Utilities.formatDate(date, tz(), 'yyyy-MM-dd HH:mm:ss');
  var utc = Date.UTC(+s.substr(0, 4), +s.substr(5, 2) - 1, +s.substr(8, 2), +s.substr(11, 2), +s.substr(14, 2), +s.substr(17, 2));
  return utc - date.getTime();
}

function fmtRange(since, until) {
  var t = tz();
  return Utilities.formatDate(since, t, 'dd MMM') + ' – ' + Utilities.formatDate(until, t, 'dd MMM yyyy');
}
function fmtNum(n) { return String(n === null || n === undefined ? 0 : n); }
function plural(n, word) { n = Number(n) || 0; return n + ' ' + word + (n === 1 ? '' : 's'); }
function pad(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
function clampInt(v, lo, hi, dflt) { var n = parseInt(v, 10); if (isNaN(n)) return dflt; return Math.min(hi, Math.max(lo, n)); }
function firstLine(s) {
  s = String(s || '').split('\n')[0].trim();
  return s.length > 90 ? s.slice(0, 87) + '…' : s;
}
function repoUrl(full) { return full ? 'https://github.com/' + full : 'https://github.com'; }
function esc(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function weekBuckets(data, since, until) {
  var out = [];
  var t = tz();
  var cursor = new Date(since.getTime());
  var idx = 1;
  while (cursor < until) {
    var end = new Date(Math.min(cursor.getTime() + 7 * 86400000, until.getTime()));
    var commits = 0, events = 0, repos = {};
    data.days.forEach(function (d) {
      d.items.forEach(function (it) {
        if (it.at >= cursor && it.at < end) {
          if (it.kind === 'commit') commits++; else events++;
          repos[it.repo] = 1;
        }
      });
    });
    out.push({
      label: 'W' + idx + ' · ' + Utilities.formatDate(cursor, t, 'dd MMM') + '–' + Utilities.formatDate(end, t, 'dd MMM'),
      commits: commits, events: events, repos: Object.keys(repos).length
    });
    cursor = end; idx++;
  }
  return out;
}

/* ---- run log kept in Script Properties ---- */

function logRun(kind, subject, ok, note) {
  var log = readLog();
  log.unshift({ at: new Date().toISOString(), kind: kind, subject: subject, ok: !!ok, note: note || '' });
  log = log.slice(0, CFG.LOG_KEEP);
  setProp(K.LOG, JSON.stringify(log));
}
function readLog() {
  try { return JSON.parse(getProp(K.LOG) || '[]'); } catch (e) { return []; }
}
function findLastRun(log, kind) {
  for (var i = 0; i < log.length; i++) if (log[i].kind === kind) return log[i];
  return null;
}

/* ---- pre-deploy check: run this from the editor before you deploy ---- */

/**
 * Prints a green/red checklist of everything the scheduled report needs.
 * Run it from the editor (▶) BEFORE pressing Deploy.
 */
function preflightCheck() {
  var out = [];
  function line(state, label, detail) {
    out.push((state === null ? '•' : state ? 'PASS' : 'FAIL') + '  ' + label + (detail ? ' — ' + detail : ''));
  }

  var s = settings();
  line(!!s.username, 'GitHub username', s.username || 'missing — set it in the web app');
  line(!!getProp(K.TOKEN), 'GitHub token stored', getProp(K.TOKEN) ? 'yes (Script Properties)' : 'missing — Save & verify');
  line(!!s.emails, 'Report e-mail', s.emails || 'missing');
  line(null, 'CC', s.cc || 'none');

  // live GitHub checks with the stored token
  try {
    var me = ghApi('/user');
    if (me.code === 200) {
      var scopes = (me.headers['X-OAuth-Scopes'] || me.headers['x-oauth-scopes'] || '');
      line(true, 'Token works', 'HTTP 200 as @' + me.data.login + (scopes ? ' · scopes: ' + scopes : ' · fine-grained token'));
    } else {
      line(false, 'Token works', 'HTTP ' + me.code + (me.message ? ' ' + me.message : ''));
    }
  } catch (e) { line(false, 'Token works', e.message); }

  if (s.username) {
    try {
      var p = ghApi('/users/' + encodeURIComponent(s.username));
      line(p.code === 200, 'GitHub profile',
        p.code === 200 ? '@' + p.data.login + ' · ' + p.data.followers + ' followers · ' + p.data.public_repos + ' public repos'
                       : 'HTTP ' + p.code);
    } catch (e) { line(false, 'GitHub profile', e.message); }
  }

  // spreadsheet access (this is the one that needs the extra OAuth scope)
  var id = logSheetId();
  if (!id) {
    line(false, 'Sheet log', 'no spreadsheet id — SHEET.ID is blank (line ~1005) and no Script Property set');
  } else {
    try {
      var ss = SpreadsheetApp.openById(id);
      var tabNow = Utilities.formatDate(new Date(), tz(), SHEET.TAB_FORMAT);
      var tabs = ss.getSheets().map(function (x) { return x.getName(); });
      line(true, 'Sheet log access', ss.getName() + ' · tabs: ' + tabs.join(', '));
      line(tabs.indexOf(tabNow) > -1, 'Tab ' + tabNow,
        tabs.indexOf(tabNow) > -1 ? 'exists' : 'will be created on the first mail (or run setupLogSheet)');
      if (SHEET.SUMMARY_TAB) {
        line(tabs.indexOf('Summary') > -1, 'Summary tab',
          tabs.indexOf('Summary') > -1 ? 'exists' : 'will be created on the first write');
      } else {
        line(null, 'Summary tab', 'disabled');
      }
    } catch (e) { line(false, 'Sheet log access', e.message); }
  }

  // schedule
  var trig = listTriggers();
  line(trig.length > 0, 'Triggers installed',
    trig.length ? trig.length + ' → ' + trig.map(function (t) { return t.fn; }).join(', ')
                : 'none — run installTriggers (or press "Install triggers" in the web app)');
  line(null, 'Weekly plan', s.weeklyDay + ' ' + pad(s.weeklyHour) + ':00');
  line(null, 'Monthly plan', (s.monthlyMode === 'LAST_DAY' ? 'last day of month' : '1st of month') + ' ' + pad(s.monthlyHour) + ':00');
  line(null, 'Time zone', tz() + ' · project: ' + (function () {
    try { return Session.getScriptTimeZone(); } catch (e) { return 'unknown'; }
  })());

  out.push('');
  out.push('Reminder: triggers run the latest SAVED code, so scheduled mails do not depend on the deployment.');
  out.push('The deployment only affects the /exec web-app URL. Use Manage deployments > edit > New version.');
  var text = out.join('\n');
  Logger.log(text);
  return text;
}

/* ---- manual debugging helpers (run from the editor if you like) ---- */

function debug_previewWeekly() {
  var w = weeklyWindow();
  var d = collectActivity(getProp(K.USER), w.since, w.until);
  d.window.totalDays = 7; d.window.cover = fmtRange(w.since, w.until);
  d.followDelta = snapshotDelta(d.profile); d.status = computeStatus(d);
  return renderWeeklyEmail(d);
}

function debug_resetAll() {
  PropertiesService.getScriptProperties().deleteAllProperties();
  removeTriggers(true);
  return 'All properties and triggers removed.';
}
