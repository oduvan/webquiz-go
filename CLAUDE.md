# CLAUDE.md

## CRITICAL: Every Code Change MUST Include

1. **Update CLAUDE.md** - Reflect architectural changes, new features, API endpoints, technical decisions. Keep this file MINIMAL - detailed user-facing info belongs in README.md
2. **Update README.md** - User-facing documentation. Only for new or changed features: a bug fix does not need a README change
3. **Update docs/** - Both Ukrainian (`docs/uk/`) and English (`docs/en/`) in sync, chapter by chapter. Only for new or changed features: a bug fix does not need a docs change. If a page looks different, retake the screenshots with `scripts/screenshots.ts`
4. **Write tests FIRST** - All functionality needs automated tests: Go tests for the server and packages, Vitest for logic in `web/src`, Playwright (`e2e/`) for what a person sees in a browser. A test that ports a Python 1.19 test carries its `py:` tag (see Testing). New tests do not need a `py:` tag
5. **Mobile support** - All UI must be responsive (<=768px viewport, `width: 100%; max-width: [size]`), and the Playwright mobile specs must pass

---

## Project Overview
WebQuiz 2.0 is the Go rewrite of the Python/aiohttp WebQuiz 1.19 (<https://github.com/oduvan/webquiz>): a quiz system with multi-quiz management, real-time WebSocket stats, admin approval workflow and question randomization. One static binary per platform, no Python. Same HTTP API, config keys, quiz format, CSV files and folders as 1.19, except what `docs` and `.github/release-notes/v2.0.md` list as differences.

## Architecture
- **Backend**: Go 1.26, `net/http` (Go 1.22 route patterns), middleware, `github.com/coder/websocket`. Module `github.com/oduvan/webquiz-go`, built with `CGO_ENABLED=0` (except the macOS desktop app, which needs cgo)
- **Two versions from the same code** (new in 2.0): the console version (no build tag, `main_console.go`) and the desktop version (`-tags desktop`, `main_desktop.go`): the same server with a tray icon instead of the console. Only files with the `desktop` tag import the tray library; `cmd/webquiz/versions_test.go` checks that the console version does not link it
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v3 (not v4) in `web/`, built to `web/dist` and embedded in the binary (`web/embed.go`). Mobile layout at <=768px. Vite `base: './'`, `build.target: ['es2019', 'safari13']`
- **Storage**: In-memory -> CSV (5s flush), YAML configs, quiz state resets on switch
- **Auth**: Session cookies for admin (master key at login), automatic local network restriction
- **Runtime dependencies** (only these): `gopkg.in/yaml.v3`, `github.com/coder/websocket`, `github.com/yuin/goldmark`, `go.starlark.net`, `golang.org/x/crypto`; `fyne.io/systray`, desktop version only (it brings `github.com/godbus/dbus/v5` on Linux), and `golang.org/x/sys/windows` for its Windows message box. Anything else needs a reason in the commit message
- **Testing**: Go unit and integration tests (in-process servers), Vitest, Playwright

## Key Files and Packages
- `cmd/webquiz/` - CLI (flags, `--help` text of 1.19), daemon mode (not on Windows), start steps (base folder, browser opening); `serving` is the start and the graceful stop both versions share; `desktop.go` is the flow of the desktop version (no build tag: the tests run it with a fake tray)
- `internal/desktop/` - desktop version: the menu as a function of the state, the `Tray` interface, the data folder rule of `WebQuiz.app`, the icons; only `systray.go` and `message_windows.go` need the `desktop` tag. Read its `doc.go`
- `internal/server/` - HTTP server. Read its `doc.go` first: file map and the rules for handlers
- `internal/quiz/` - read, check and score quizzes
- `internal/checker/` - checker code of text questions with Starlark. Its `doc.go` has the exact rules and differences from Python
- `internal/config/` - config structs and loading (`webquiz.yaml`)
- `internal/pyval/` - Python/PyYAML value rules (`LoadYAML`, `Equal`, `Str`, `Truthy`)
- `internal/i18n/` - student texts and API error texts (uk/en); `i18n.Tray` has the desktop menu texts, apart from the page texts
- `internal/timelimits/` - quiz time limit rules
- `internal/explanations/` - question explanations: Markdown -> safe HTML (goldmark)
- `internal/review/` - the queue of answers that wait for the teacher's check (`manual_check`) and how they are handed to review pages (port of `manual_review.py`)
- `internal/tunnel/` - SSH tunnel manager; `internal/transfer/` - file transfer between servers
- `internal/wifi/` - reads and writes `wifi.conf` and the saved networks (`wifi/*.conf` next to it) of the Raspberry Pi image (`webquiz-ansible`)
- `internal/netinfo/`, `internal/version/` - network addresses; version and repository address (`RepoURL`, `PagesURL` live only here)
- `internal/testutil/` - `StartServer` (in-process server on a free port, temp folders), `BuildBinary`, `BuildDesktopBinary`
- `web/` - six pages: `index.html` (quiz), `admin.html`, `files.html`, `live-stats.html`, `csv-table.html`, `review.html`; sources in `web/src/{quiz,admin,files,livestats,csvtable,review,shared}`; `web/build/gzip.ts` is the Vite plugin that writes the gzip copies
- `e2e/` - Playwright tests; `e2e/fixtures/server.ts` starts the built binary in a temp folder
- `scripts/screenshots.ts` - takes the screenshots of `docs/imgs` from the real binary; `scripts/icons` draws the desktop icons (`go run ./scripts/icons`; a test checks the committed files)
- `migration/` - `python-tests.txt` (911 ids of the 1.19 tests) and the check that every id is ported (a normal Go test)
- `harness/` - classroom test harness in TypeScript: a real server, real browsers, a scripted teacher, scripted and AI agent students, and teacher scenarios where an AI agent teacher uses `harness/teacher.ts` and starts automatic students (`npx tsx harness/run.ts <scenario>`, ports 8199 and 8198). `harness/matrix.ts` takes scripted students through all pairs of quiz settings and config and checks every screen against 1.19 (free ports, output in `harness/runs/<stamp>-matrix/`); checks of features new in 2.0 (the answer verdict) say "new in 2.0" and are skipped against a 1.19 server. Only the `harness/*.test.ts` files run as tests (`npm --prefix harness test`). See `harness/README.md`
- `installer/webquiz.iss` - Inno Setup script for the Windows installer (installs the desktop version as `webquiz.exe`)
- `packaging/macos/` - `Info.plist` template and icon set of `WebQuiz.app`
- `docs/uk/`, `docs/en/`, `docs/imgs/` - user guide (compiled to PDF with the version)
- `gh-pages/index.html` - download page template (version placeholder: `{{VERSION}}`); `gh-pages/docs/` - Docsify config (en/, uk/)
- `VERSION` - the version; `Makefile` - build, test, dist

## API Endpoints

Same paths, methods, JSON fields, status codes and error texts as 1.19, except where 1.19 gave private data without the master key (see "Private data" in Features).

**Public:**
- `POST /api/register` (optional `registration_token`: a repeat with the same token returns the existing user), `PUT /api/update-registration`, `POST /api/submit-answer` (repeat with the same answer returns the stored result; a different answer to an answered question -> 409; after a timeout any answer to that question returns the stored timeout; response has `test_completed` and, for a timeout, `timed_out: true`; `explanation_html` when the running quiz has `show_right_answer` and `show_explanation` on and the question has an explanation, never on a whole-quiz timeout), `POST /api/question-start` (starts no clock for an answered question; response has the `question` without its answer and adds `remaining_seconds` / `quiz_remaining_seconds` when a time limit applies), `GET /api/verify-user/{user_id}`
- `GET /attach/{filename}` - Download quiz file attachment (Content-Disposition: attachment)

**Admin (session cookie required, local network only):**
- `POST /api/admin/auth` - Authenticate with master key in request body (`{"master_key": "..."}`)
- `GET /api/admin/check-session`, `GET /api/admin/version-check`, `PUT /api/admin/approve-user`, `POST /api/admin/force-show-answers`, `GET /api/admin/list-quizzes` (also `downloadable_quizzes`), `POST /api/admin/switch-quiz` (optional `settings`: start settings for this run; 400 with `errors` and no switch when invalid; response has the running `settings`), `GET /api/admin/config` (`config_path`, `config_content`, `config_data`), `PUT /api/admin/config` (accepts `{content: yaml}` or `{data: {section: {...}}}` for JSON partial update; response includes `config_content` and `config_data`)
- `POST /api/admin/preview-explanation` - Render explanation Markdown for the editor preview (`{"markdown": "..."}` -> `{"html": "..."}`)
- Quiz management: `GET /api/admin/quiz/{filename}`, `POST /api/admin/create-quiz`, `PUT /api/admin/quiz/{filename}`, `DELETE /api/admin/quiz/{filename}`, `POST /api/admin/download-quiz`, `POST /api/admin/unite-quizzes`, `POST /api/admin/validate-quiz` (checks quiz data without saving). A name with a folder part is refused
- Editor pickers: `GET /api/admin/list-images` (images in quizzes/imgs/), `GET /api/admin/list-files` (list files in quizzes/attach/)
- Checker templates: `GET /api/admin/list-checker-templates`
- File management: `GET /api/files/list`, `GET /api/files/{type}/view/{filename}`, `GET /api/files/{type}/download/{filename}`, `PUT /api/files/quizzes/save/{filename}`
- Wi-Fi of the Raspberry Pi (404 without `WEBQUIZ_WIFI_CONF`): `GET /api/files/wifi` (`{path, settings, folder, networks: [{name, use, settings}]}`, `password_set` instead of the passwords), `PUT /api/files/wifi` (the form or `{content: text}`; 400 with `errors`), `GET /api/files/wifi/text` (`{content}`, with the passwords); saved networks: `POST /api/files/wifi/networks`, `PUT|DELETE /api/files/wifi/networks/{name}`, `GET .../{name}/text`, `POST .../{name}/use` (copies it to `wifi.conf`). Every change answers with the new state and a `message`
- Tunnel management: `POST /api/admin/tunnel/connect`, `POST /api/admin/tunnel/disconnect`
- File transfer: `GET /api/admin/transfer`, `POST /api/admin/transfer/send` (`{to, files: [{type, name}]}`), `POST /api/admin/transfer/{request_id}/accept` (optional `{files: [{type, name, action: save|replace|rename|skip, new_name}]}`; 400 keeps the request open), `POST /api/admin/transfer/{request_id}/reject`

**Server-to-server (through the tunnel, protected by the offer token, not by IP):**
- `POST /api/transfer/offer`, `GET /api/transfer/download/{token}/{type}/{filename}`, `POST /api/transfer/result`. The JSON must stay byte-compatible with the Python server (1.19 and 2.0 servers can send files to each other)

**Pages (admin pages: local network only):**
- `GET /` quiz page; `GET /admin/`, `/live-stats/`, `/files/`, `/review/` (also without the final slash), `GET /files/csv/{filename}` (`?question=`, `?user=`, `?embedded=1`); `GET /api/picture/{id}` (a locked quiz picture); `/assets/`, `/imgs/`

**WebSockets:**
- Every socket refuses a page of another website (`fromOwnPage`: the host name of `Origin` must be the one of `Host`)
- `WS /ws/live-stats`, `WS /ws/admin` (guard of the admin API, refused before the upgrade; `/ws/admin`: admin approval, tunnel status, `transfer_request`, `transfer_request_removed`, `transfer_result`; `review` in `initial_state` and `review_status` `{has_manual, pending_count, reviewers}`)
- `WS /ws/review` (guard of the admin API, refused before the upgrade; ping every 30 s): server sends `review_state` `{item: {review_id, question, image, answer, correct_value, points} | null, pending_count, has_manual, already_decided}`; page sends `verdict` `{review_id, is_correct: bool}`, `take_shared`, `ping`

## Boot Data Contract
Every HTML entry in `web/` has `<title>__WEBQUIZ_TITLE__</title>` and `<script id="webquiz-boot" type="application/json">__WEBQUIZ_BOOT__</script>`. The server replaces the title with HTML-escaped text and the marker with JSON where `<`, `>` and `&` are written as `\u003c`, `\u003e` and `\u0026` (so `</script>` in quiz text cannot end the script). Page data lives in `QuizBoot`, `AdminBoot`, `FilesBoot`, `LiveStatsBoot`, `CSVTableBoot`, `ReviewBoot` (`internal/server/pages.go`) and is read in `web/src/shared/boot.ts`. Asset URLs are relative on the quiz page (`./assets/`, `api/...`, `imgs/...`) because it is also served under `{base_url}/{socket_name}/`; admin pages may use absolute `/api/...` and the server rewrites their `./assets/` to `/assets/`.

## Dev Commands

```bash
make web          # npm ci + build the pages into web/dist (needed before any go build/test)
make build        # web + bin/webquiz
make test         # go vet + go test -race ./...
make test-web     # tsc --noEmit + Vitest
make e2e          # Playwright against the built binary (e2e/.bin/webquiz)
make build-desktop   # the desktop version for this computer: bin/webquiz-desktop
make dist         # all release binaries and zips in dist/
make dist-macos-app  # dist/WebQuiz.app and webquiz-macos-app.zip (only on a Mac: cgo)
make release-check
go test ./migration/   # only the check that every Python test id is ported (make test runs it too)
gofmt -l .        # must print nothing (CI checks it)

./bin/webquiz --master-key secret123    # run
./bin/webquiz -d                        # daemon (not on Windows)
```

Screenshots of the docs: `make build && npm --prefix scripts ci && npm --prefix scripts run screenshots`.

### Environment Requirements
- Go 1.26+, Node.js 22+
- Minimum systems of the binaries: macOS 12+, Windows 10+ (Go requirement). Linux: amd64, arm64, 32-bit ARM (`GOARM=6`)
- Environment variables: `WEBQUIZ_MASTER_KEY`, `WEBQUIZ_BINARY_DIR`, `WEBQUIZ_IS_BINARY`, `WEBQUIZ_WIFI_CONF` (path of `wifi.conf`, set by the start script of the Raspberry Pi image), and for tests only `WEBQUIZ_TIME_LIMIT_GRACE_SECONDS`, `WEBQUIZ_TIME_LIMIT_CHECK_INTERVAL`

## Testing
- **Ports**: no test uses a fixed port. `testutil.StartServer` and the Playwright fixture pick a free port. CLI tests that run the real binary also use a free port
- **Go**: in-process servers with `internal/testutil` (temp folders, `ServerOptions.FlushInterval` instead of sleeping 5 s for CSV). Run with `-race`
- **Desktop version**: the flow runs with a fake tray and a fake browser (`cmd/webquiz/desktop_test.go`); `testutil.BuildDesktopBinary` builds the real one for Linux, tested without a tray (no D-Bus session). The real tray cannot run in CI; the `macos-app` job builds `WebQuiz.app` on a Mac
- **`py:` tags**: a test that ports a Python 1.19 test has `// py: <id>` right above it (or a `py:` field in a table case), with the id copied exactly from `migration/python-tests.txt`. It checks what the Python test checked; where the new UI makes that impossible, it checks the same behavior another way and a comment says why. TypeScript tests use the same comment. `migration/ported_test.go` fails when an id has no tag
- **Playwright** (`e2e/`): each test starts its own server through `fixtures/server.ts` (`WEBQUIZ_BINARY_DIR` = a temp folder, `WEBQUIZ_IS_BINARY=0`), so tests run in parallel. `@playwright/test` is pinned to 1.63.0
- Tests must not depend on the developer's shell: the fixture removes `WEBQUIZ_MASTER_KEY` and the time limit variables

## Technical Decisions
- **Concurrency**: one `sync.Mutex` (`s.mu`) guards quiz state. Release it with defer (`s.withLock`) so a recovered panic cannot leave it locked. Never hold it during WebSocket sends, HTTP calls or slow file work. Lock order: `configMu`, `csvMu`, then `mu`. `SwitchQuiz` takes `csvMu` and `mu` itself. `s.text()`, `s.isTrustedIP()`, `s.validSession()` take `mu` themselves, so inside a locked section use `s.translations[...]`. Checker code runs without the lock: submit-answer checks, runs the checker, then repeats the checks under the lock before it stores. `go test -race` must pass. Details: `internal/server/doc.go`
- **Retries are safe**: a student's request can arrive twice at once. One user per `registration_token`, one stored answer per question, identical replies (tests: `TestConcurrentSubmitSameAnswer`, `TestConcurrentRegisterSameToken`)
- **Python-compatible values**: request JSON is decoded with `UseNumber` so `1` and `1.0` differ like in Python; YAML is read with `pyval.LoadYAML` (PyYAML / YAML 1.1 rules); quiz files are written like PyYAML's `yaml.dump`; a config value of the wrong type is read as the intended text or number
- **Checker code runs in Starlark** (`go.starlark.net`) after a rewrite step that turns Python-only syntax into Starlark (`assert` with message, f-strings with format specs, `**`, chained comparisons). Not supported: `try`, `raise`, `class`, `import`, `with`, `global`; `len()` and indexing of text count bytes (use `list(s)`). A checker stops after 2 seconds or when it uses too much memory, and the answer is then wrong. Loading a quiz logs a warning for each checker that does not compile. Helpers: `to_int`, `distance`, `direction_angle`, `math`. Rules: `internal/checker/doc.go`
- **Base folder**: `WEBQUIZ_BINARY_DIR` if set, else the folder of the executable. The binary sets `WEBQUIZ_BINARY_DIR`, changes into it, and sets `WEBQUIZ_IS_BINARY=1` when unset (then the browser opens `/admin/` after start). Config, quizzes, logs, CSV and `static/` live there. `WebQuiz.app`: the folder that holds the app, or `~/Documents/WebQuiz` when macOS runs a read-only copy (App Translocation), the folder cannot be written, or the app is in `/Applications` or `~/Applications` (`desktop.DataFolder`; the menu then shows the folder)
- **Desktop version** (new in 2.0) - the menu: "WebQuiz <version> — <student address>" (the first address of the admin page's list, looked up again every 30 s) or the start error (a busy port gets a plain text; a broken `webquiz.yaml` is shown while the server runs with the defaults, as in the console version), the folder line, open admin panel / live stats / file manager at `http://127.0.0.1:<port>/`, Quit. Texts: `i18n.Tray` (uk/en by `language`). Quit, Ctrl+C, SIGTERM and the end of the session all call the same stop (`serving.stop`), which writes the waiting CSV rows. Nothing goes to stdout/stderr (Windows GUI program, `-H windowsgui`): log lines from before the log file are kept and written to it, Go's standard log (the tray library) goes to it too, and Windows also shows a message box. `-d` is not supported (a log line). macOS: `runtime.LockOSThread` in `init`, the tray runs on the main thread. Linux: StatusNotifierItem over D-Bus; without a tray the server still runs
- **Middleware-based error handling**: handlers return an error; the error text becomes `{"error": text}` like 1.19
- **Configuration**: `internal/config`, all sections optional, validated before save. Quiz-wide on/off settings must be real booleans
- **11 digits user ID** (random; 1.19 had 6) stored by user_id as key. The number alone opens the student's results at `verify-user`, so it must not be possible to try them all; 11 digits is the most that Excel shows as they are
- **Server-side timing** for accuracy. A question's clock starts at `POST /api/question-start` (when the page shows it), also for the first question; registration and approval do not start it. A repeated question-start does not restart it. `current_question_ids[user_id]` names the question whose clock runs; `quiz_start_times[user_id]` is the whole-quiz clock. question-start returns 404 for an unknown question and starts clocks only for the student's next unanswered question. `question_ready_times[user_id]` is the fallback start for the time limit check when an answer arrives without question-start
- **Quiz time limits** - `internal/timelimits`: `per_question` or `whole_quiz` seconds (0 = none), questions may set their own in per-question mode. Submit order: stored timeout -> repeat/order/409 checks -> whole quiz -> empty answer -> late answer past `L + grace` -> timeout -> normal. Grace 5 s. A timeout is stored as `selected_answer` "" in CSV, `is_correct` false, 0 points; live stats state `"timeout"`. A watcher goroutine runs `check_time_limits` every second for pages that went quiet
- **Multi-file quiz system** in `quizzes/` dir, auto-created with a default quiz if missing; names with a folder part are refused
- **Smart CSV naming** with quiz prefix + shared `NNNN` suffix (never overwrites; numbering continues after files left by 1.19). Files: `{quiz}_{NNNN}.csv`, `.users.csv`, optional `.answers_with_users.csv` (`extra_answers_with_users_csv: true`)
- **Quiz state reset** on switch for complete isolation; a failed switch keeps the running quiz. Pending CSV rows are written on switch and on shutdown
- **In-memory -> CSV** with 5s periodic flush; every file write uses `flush()` + `fsync`
- **Randomization**: server-side order per student at registration (`question_order`), client reorders. `stick_to_the_previous: true` keeps questions adjacent (groups shuffled as units)
- **Test completion** is detected by answer count, not question ID
- **Points**: default 1, decimals with at most 2 places, > 0; sums are rounded to 2 decimals and shown as whole numbers when whole (`normalize_points`/`sum_points` on the server, `formatPoints` in `web/src/shared/points.ts`)
- **Start settings** - the admin start pop-up sends `settings` (show_right_answer, randomize_questions, show_answers_on_completion, show_final_list, show_explanation, time_limit) with `switch-quiz`; they are kept for that file's run and never written to the file. A restart of the same file keeps them; another file drops them
- **Question explanations** - Markdown with goldmark, raw HTML shown as text, harmful links as plain text; sent only in the answer reply, never in the boot data
- **Manual check** - `manual_check: true` makes a text question (`Question.IsText` = has `checker` or `IsManual`) whose answer a teacher marks right/wrong on `/review/`. The answer is stored with `PendingReview` (is_correct null in results, empty in CSV, live stats `"pending"`) and goes into `s.reviewQueue` (under `mu`). Each review page gets its own `review_state`, queued per client under `mu` (`review_socket.go`); one answer per page, `take_shared` to help, first verdict wins. A verdict updates the stored answer and CSV row, recalculates finished students' results (keeps `completed_at`), sends a live stats `state_update`, and sets `csvRewriteNeeded`: the next flush writes the answers CSV (and `answers_with_users`) again from `allResponses` through `<file>.tmp` + fsync + rename. `final_results` has `pending_count`; the results screen polls `verify-user` every 5 s while it is > 0. Editor folded questions show `.manual-check-indicator`: only the ✍️ icon like 🔗/🖼️/📎, title "Ручна перевірка" (`indicatorsOf().manual`); live stats headers get ✍️. Student and review texts never say "teacher" (`TestManualCheckTextsNeverSayTeacher`). The review page logs in like the file manager (`check-session`, else the master key form; same `admin_session` cookie). Design: `docs/superpowers/specs/2026-11-25-manual-check-design.md`
- **Answer verdict** (new in 2.0) - while right answers are shown, `#answer-verdict` says "✓ Правильно" / "✗ Неправильно" (`answer_verdict_*` texts) left of "Continue", from the reply's `is_correct`. None for a timeout; gone on the next question and the explanation step
- **Plain text, never HTML** - quiz text and student input are shown as plain text on every page (React escapes text; no `dangerouslySetInnerHTML` for them); explanation HTML comes only from the server renderer
- **Dynamic answer visibility** - `show_answers_on_completion: true` reveals correct answers after all approved students complete; admin can force it (`force-show-answers`, resets on quiz switch)
- **Student request retry** - the quiz page retries on network errors, 15 s timeouts and 502/503/504 (1 s, 2 s, 4 s, then every 5 s) with a banner; the answer is locked while it is sent
- **Local network restriction** - admin API, pages and WebSockets only from private networks (RFC 1918 + loopback). `getClientIP` trusts `X-Forwarded-For` / `X-Real-IP` only when the TCP peer is loopback, and takes the **last** `X-Forwarded-For` entry
- **Config hot-reload** - `PUT /api/admin/config` applies registration settings, `admin.trusted_ips`, downloadable quizzes, tunnel config at once; server host/port, paths, master_key need a restart (message lists them). The quiz is always restarted. On failure the file is rolled back. Partial JSON updates keep comments and blank lines (`config.MergeYAML`, a line editor on a yaml.v3 node tree); the merged text is written only when it reads back as the old values with the update in them (`config.CheckMerge`), else the answer is a 500 and the file stays
- **Config form editor** - File manager Config tab has Form/YAML toggle; Form sends `{data: {...}}`. `registration.disabled_fields` keeps field names without showing them
- **SSH tunnel** - optional, admin clicks connect (no auto-connect); ED25519 keys auto-generated next to the program; auto-reconnect with backoff (5 s -> 300 s); status over `WS /ws/admin`; `tunnel.config` bypasses the server fetch; HTTP for IP addresses, HTTPS for names when fetching `tunnel_config.yaml` (IPv6 works)
- **File transfer between servers** - "ask first, then send" over the public tunnel URLs; offer token (30 min), receiver admin accepts per file (save/replace/rename/skip); only `.yaml/.yml`, `.log`, `.csv`, plus images and attachments of offered quizzes; SHA-256 per file; `_build_plan()` validates all choices before any download. State in memory
- **Private quiz archives** - a `quizzes` entry may carry `auth_header_token`; the config's `download_path` and `folder` are used, never the request's; the token goes only to https URLs (or http on localhost). GitHub: use `https://api.github.com/repos/OWNER/REPO/zipball/REF`. If `folder` is missing at the archive top level and exactly one directory was extracted, it is retried inside it
- **Quiz download folder validation** - path traversal protection (no `..`, no absolute paths, stays inside `quizzes/`)
- **Version check** - the admin panel compares the running version with `--version` of the file on disk ("restart required"), and asks GitHub releases of `oduvan/webquiz-go` for a newer one
- **Quiz interface language** - `language` (`uk` or `en`, default `uk`) from `internal/i18n`; the pages get the texts in the boot data; hot-reloadable
- **Dark/Light theme** - toggle on every page, `theme` key in localStorage, CSS variables. The button (and the student's name badge on the quiz page) sit at the top of the page with `position: absolute` and scroll away with it, as in 1.19; never `position: fixed`, which covered the text on a phone
- **Quiz file attachments** - `file` field, files in `quizzes/attach/`, served at `/attach/` with forced download
- **Gzip copies of the page files** - `vite build` writes `name.gz` (best compression, only when smaller) next to every .js, .css, .svg and .json in `web/dist`. `serveAssets` sends the copy when Accept-Encoding allows gzip, with `Content-Encoding: gzip`, the type of the file itself and `Vary: Accept-Encoding`. Pictures (`/imgs/`) and the HTML pages (made per request) are sent as they are
- **Question text copy prevention** - questions have `user-select: none` and a `copy` handler; text inputs stay selectable
- **Wi-Fi tab** (new after 2.1.0) - the file manager shows it only when `WEBQUIZ_WIFI_CONF` is set. A variable and not an option, because an older webquiz ignores a variable but does not start with an unknown option. The device runs `wifi.conf` as a shell script as root. So the form (`wifi.Save`) puts every value in single quotes, and the Text view (`text.go`) accepts only notes and known keys with plain values: no commands, no `$`, no other variables (`PATH`, `WEBQUIZ_BIN`); lines the file already had may stay. The form never gets the passwords, an empty field keeps the saved one; the Text view has them. Saved networks (`networks.go`) follow the rules of the setup page (`wifi-setup-server.py`: names, the hotspot of `wifi.conf` goes along). `Use` first saves the network of `wifi.conf` when it is not in the list. WebQuiz only writes the file: the device reads it at the next boot
- **Questions come one by one** - the quiz page holds no questions (1.19 sent them all before the registration). `register` and `verify-user` give only `question_ids` (the student's order), and the `question-start` reply holds the `question`: the student's next one or one already answered, never one that is ahead. A student who waits for approval gets 403 from `question-start` and `submit-answer`. Do not add a way to get a question without starting its clock. Tests: `questions_early_test.go`
- **Pictures come early, but locked** - the page downloads all pictures of the quiz while the student fills in the form (`pictures.go`, `web/src/quiz/pictures.ts`). `GET /api/picture/{id}` gives a picture encrypted with ChaCha20 under a name that says nothing (id and key: HMAC of path, file version and a secret of this server run); the `question-start` reply brings the keys (`pictures`). `register`/`verify-user` also give `question_pictures` (question id -> picture ids), so the page downloads in the student's order, 3 at a time, and goes on with `Range` after a break. The page sends `question-start` only when the question's pictures are here, so the clock does not run while they download; not when the whole-quiz clock runs or after a reload with `clock_running: true`. Tests: `pictures_test.go`, `pictures.test.ts`, the harness's `weak-network*` scenarios
- **Private data** - config, logs, results, right answers, the list of quizzes and student names are given only by routes with the `adminOnly` guard. An admin page is sent to any device of the local network before the login, so its boot data must not have any of this: the page asks an API after the login. `/imgs/` does not list its files. The quiz page does not name other quizzes. `private_data_test.go` opens every address without a key and looks for secrets: add new kinds of private data there

## Key Flows

**Quiz**: Load YAML -> boot data in HTML (no questions) -> register user -> cookie session -> question-start gives one question -> submit answer -> the next question-start -> validate -> in-memory -> CSV flush
**Approval**: Register -> `approved: false` -> admin WebSocket notified -> approve -> student checks -> quiz begins -> timing starts at question-start
**Admin**: Switch quiz -> reset all state -> new CSV files
**Config Hot-Reload**: validate YAML -> back up -> write -> reload -> detect restart-required changes -> apply safe ones -> reload templates -> disconnect tunnel -> restart quiz. On failure: roll back the file
**Startup**: base folder -> load config -> create server -> log file -> log environment info -> tunnel init -> load questions -> start CSV flush and time limit watcher -> routes

## Important Notes
- Config (`webquiz.yaml`): all sections optional, editable in `/files/`, hot-reloaded on save. Options are documented in `docs/en/040_config.md`
- Questions use **0-indexed** `correct_answer` and optional `points`; text questions are detected by `checker` (no `type`, `options` or `correct_answer`)
- Usernames are unique per quiz session
- Release notes: if `.github/release-notes/v<version>.md` (for example `v2.0.1.md`) exists at the release tag, the workflow puts it at the top of the GitHub release notes. Screenshots go in `.github/release-notes/images/v<version>/`. To change the notes of a release that is already published, edit the file on master and run the "Update release notes" workflow (`update-release-notes.yml`) with the version

## Release
**Trigger**: GitHub Actions -> "Release" -> enter version (X.Y.Z); tick "pre-release" for a test build that is not shown as the latest release

**Process**: write `VERSION` and tag -> build the web pages once -> `make dist-binaries` (console: Linux amd64/arm64/arm, macOS Intel/Apple Silicon, Windows; desktop: Linux amd64 zip and the Windows GUI exe) -> on a macOS runner `make dist-macos-app` (universal `WebQuiz.app`, ad hoc signed, `webquiz-macos-app.zip`) -> Windows installer (Inno Setup) from the desktop exe -> PDFs of the docs (pandoc + xelatex, uk/en) -> GitHub release with the zips, the installer, the macOS app and the PDFs -> deploy GitHub Pages

**GitHub Pages**: https://oduvan.github.io/webquiz-go/ - download page and Docsify docs (no build step). `deploy-pages.yml` is manual or called by the release workflow
