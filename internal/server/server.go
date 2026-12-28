package server

import (
	"context"
	"crypto/rand"
	"fmt"
	"github.com/oduvan/webquiz-go/internal/netinfo"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/oduvan/webquiz-go/internal/checker"
	"github.com/oduvan/webquiz-go/internal/config"
	"github.com/oduvan/webquiz-go/internal/i18n"
	"github.com/oduvan/webquiz-go/internal/quiz"
	"github.com/oduvan/webquiz-go/internal/review"
	"github.com/oduvan/webquiz-go/internal/timelimits"
	"github.com/oduvan/webquiz-go/internal/transfer"
	"github.com/oduvan/webquiz-go/internal/tunnel"
	"github.com/oduvan/webquiz-go/web"
)

// The quiz rules (internal/quiz) run checker code through these hooks. They
// are set once, when the program starts, before any server exists.
func init() {
	quiz.RunChecker = func(code, answer string) (bool, string) {
		result := checker.Check(code, answer)
		return result.Correct, result.Error
	}
	quiz.ValidateChecker = func(code string) (string, int, bool) {
		if err := checker.Validate(code); err != nil {
			return err.Msg, err.Line, false
		}
		return "", 0, true
	}
}

// NoGrace is the Options.Grace for "no grace at all": an answer that comes
// after the time limit is late.
const NoGrace time.Duration = -1

// DefaultFlushInterval is how often answers and users are written to the
// CSV files (periodic_flush).
const DefaultFlushInterval = 5 * time.Second

// DefaultReviewHeartbeat is how often the server pings a review page
// (aiohttp's heartbeat=30). A page that does not answer within half of it is
// dropped, so the answer it showed goes to another teacher.
const DefaultReviewHeartbeat = 30 * time.Second

// Options are settings of a server that do not come from webquiz.yaml.
type Options struct {
	// Grace is how long after a time limit an answer still counts. Zero means
	// the default: timelimits.GraceSeconds(), which reads
	// WEBQUIZ_TIME_LIMIT_GRACE_SECONDS (5 s when it is not set). NoGrace (or
	// any negative value) means no grace.
	Grace time.Duration
	// CheckInterval is how often the time limit watcher runs. Zero means
	// timelimits.CheckInterval() (WEBQUIZ_TIME_LIMIT_CHECK_INTERVAL, 1 s).
	CheckInterval time.Duration
	// FlushInterval is how often waiting answers and the users are written to
	// the CSV files. Zero means DefaultFlushInterval (5 s, as in Python);
	// tests make it short so they need not wait.
	FlushInterval time.Duration
	// ReviewHeartbeat is how often a review page (/ws/review) is pinged.
	// Zero means DefaultReviewHeartbeat (30 s); tests make it short.
	ReviewHeartbeat time.Duration
	// Executable is the program file whose version the version check compares
	// with the running version (it is run with --version). Empty means the
	// file of this program, found when the server is made. Tests use a small
	// script, because in a test the program file is the test binary.
	Executable string
	// Now is the clock (nil: time.Now). Tests can move time with it.
	Now func() time.Time
	// Logger gets every log line in addition to the log file in logs_dir.
	// Nil means the console (stderr), in the same format as the file.
	Logger *slog.Logger
	// Pages are the built web pages (web/dist). Nil means the pages built
	// into the program (package web).
	Pages fs.FS
	// WiFiConfig is the path of wifi.conf, the Wi-Fi settings of a Raspberry
	// Pi with the ready-made image. The program takes it from the environment
	// variable WEBQUIZ_WIFI_CONF, which the image sets. The saved networks
	// are in the folder "wifi" next to it. Empty means this computer has no
	// such file, and the file manager has no Wi-Fi tab.
	WiFiConfig string
	// NetworkInterfaces finds the addresses shown as "URL for other
	// devices" on the admin page (get_network_interfaces). Nil means the
	// machine's own addresses (netinfo.Interfaces); tests give fixed ones.
	NetworkInterfaces func(includeIPv6 bool) []string
}

// User is a registered student: an entry of Python's users dict.
type User struct {
	ID            string            // user_id: 6 digits
	Username      string            // username
	RegisteredAt  string            // registered_at: when the student registered, ISO format
	Approved      bool              // approved: false while the student waits for the teacher
	Fields        map[string]string // the extra registration fields: field name -> value
	QuestionOrder []int             // question_order: the student's own order of question ids; nil when not shuffled
}

// answerResult is an entry of Python's answer_results: the stored reply to
// an answer, so that a repeated request gets the same reply.
type answerResult struct {
	SelectedAnswer any            // the answer as the request sent it
	Response       map[string]any // the reply
	TimedOut       bool           // the answer was a timeout
}

// liveState is the state of one question of one student on the live stats
// page: "think", "ok", "fail", "timeout" or "pending" (the answer waits for
// the teacher), and the seconds it took (null while the student thinks).
type liveState struct {
	State     string   `json:"state"`
	TimeTaken *seconds `json:"time_taken"`
}

// Server is the WebQuiz server, Python's TestingServer.
//
// Concurrency: mu guards every field below it. Handlers do their state work
// while holding mu and let it go before slow work (HTTP calls, big file
// writes). WebSocket messages are only queued under mu (see broadcastLiveStats);
// the sending happens in other goroutines. Lock order: mu, then a hub's lock.
type Server struct {
	// Fixed when the server is made.
	grace         time.Duration
	checkInterval time.Duration
	flushInterval time.Duration
	heartbeat     time.Duration // the ping interval of review pages
	now           func() time.Time
	pages         fs.FS
	interfaces    func(includeIPv6 bool) []string
	log           *slog.Logger
	logOut        *lockedWriter
	quizzesDir    string // paths.quizzes_dir
	logsDir       string // paths.logs_dir
	csvDir        string // paths.csv_dir
	staticDir     string // paths.static_dir
	logFile       string // log_file: logs_dir/NNNN.log
	wifiConfig    string // Options.WiFiConfig: the path of wifi.conf, "" without Wi-Fi settings
	masterKey     string // master_key: a change in the config needs a restart
	pictureSecret []byte // the ids and keys of the quiz pictures come from it (pictures.go)
	executable    string // the program file, for the version check
	handler       http.Handler

	// ctx ends when Close is called. Use it, not a request's context, for
	// work that must outlive the request: aiohttp did not stop a handler when
	// its client went away. tunnel.Manager.Connect is such work.
	ctx    context.Context
	cancel context.CancelFunc

	liveStatsClients *wsHub // websocket_clients: the live stats pages
	adminClients     *wsHub // admin_websocket_clients: the admin pages
	reviewClients    *wsHub // the review pages (/ws/review); their answers are in reviewQueue

	// tunnel is the SSH tunnel (tunnel_manager); nil when the config has no
	// tunnel server. Its status callback must not take mu.
	tunnel      *tunnel.Manager
	tunnelNames atomic.Pointer[tunnelNames] // tunnel.server and socket_name for its status messages

	// transfer sends files to other servers on the same tunnel server and
	// receives theirs (TestingServer.transfer). It takes its own lock and
	// then mu (see transfer_handlers.go): never call it while holding mu.
	transfer *transfer.Manager
	// endpointForTests replaces the tunnel's public address in tests of the
	// transfer between two servers (export_test.go); nil otherwise.
	endpointForTests atomic.Pointer[func() (string, string, bool)]

	loops     sync.WaitGroup // the flush loop and the time limit watcher
	startOnce sync.Once
	closeOnce sync.Once

	// csvMu lets one CSV flush or one choice of new CSV file names (a quiz
	// switch) happen at a time, so a new run never picks the number of files
	// that a flush is still writing. Lock order: csvMu, then mu.
	csvMu sync.Mutex

	// configMu lets one config save run at a time (the file is read, changed
	// and written back). Lock order: configMu, csvMu, mu.
	configMu sync.Mutex
	// configHook, when set, runs in a config save before the new settings are
	// applied; an error makes the save fail and roll back. For tests.
	configHook func(*config.Config) error
	// mergeHook, when set, replaces config.MergeYAML in a config form save,
	// so a test can give the save a merge that went wrong. For tests.
	mergeHook func(original []byte, partial map[string]any) ([]byte, error)

	// wifiMu lets one request work with the Wi-Fi files at a time. It is never held
	// together with another lock.
	wifiMu sync.Mutex

	mu sync.Mutex

	// Settings that the admin can change while the server runs (config hot reload).
	cfg          *config.Config    // config: the server's own copy
	translations map[string]string // translations of cfg.Language; never changed in place
	// adminSessions holds the admin session tokens (cookie admin_session)
	// with their creation time. Sessions stay until the server stops.
	adminSessions map[string]time.Time

	// The running quiz.
	currentQuizFile         string     // current_quiz_file: path in quizzes_dir; "" until a quiz runs
	csvFile                 string     // csv_file: the answers CSV of this run
	userCSVFile             string     // user_csv_file: the users CSV of this run
	answersWithUsersCSVFile string     // answers_with_users_csv_file; "" when not enabled
	quiz                    *quiz.Quiz // the running quiz with the start settings applied; a switch sets a new one, the old one is never changed
	startSettings           map[string]any
	startSettingsQuiz       string // start_settings_quiz: the quiz file the start settings belong to

	// The state of one quiz run (reset_server_state clears it).
	users              map[string]*User                 // users: user_id -> student
	userOrder          []string                         // the user_ids in the order the students registered (Python's dict order)
	userResponses      []*answerRow                     // user_responses: answers not yet written to the CSV files
	userProgress       map[string]int                   // user_progress: user_id -> last answered question id
	questionStartTimes map[string]time.Time             // question_start_times: user_id -> start of the running question clock
	currentQuestionIDs map[string]int                   // current_question_ids: user_id -> question whose clock runs
	quizStartTimes     map[string]time.Time             // quiz_start_times: user_id -> first question-start (whole-quiz clock)
	questionReadyTimes map[string]time.Time             // question_ready_times: user_id -> when the next question became available
	userStats          map[string]*userStats            // user_stats: user_id -> final results of a student who finished
	userAnswers        map[string][]*answerRecord       // user_answers: user_id -> answers for the statistics
	answerResults      map[string]map[int]*answerResult // answer_results: user_id -> question id -> stored reply
	registrationTokens map[string]string                // registration_tokens: token -> user_id
	liveStats          map[string]map[int]liveState     // live_stats: user_id -> question id -> state
	forceAllCompleted  bool                             // force_all_completed: the admin pressed "Show answers"

	// Manual check (manual_check: true). reviewQueue holds the answers that
	// wait for a teacher and the open review pages; a quiz switch clears the
	// answers but keeps the pages. allResponses is every answers CSV row of
	// the run, in order: a verdict changes a row that may be in the file
	// already, so csvRewriteNeeded makes the next flush write the whole file.
	reviewQueue      *review.Queue[*wsClient, reviewRefs]
	allResponses     []*answerRow
	csvRewriteNeeded bool

	// answersBeingChecked counts, per user_id, the answers whose checker runs
	// right now without the lock (see submitAnswer). The time limit watcher
	// leaves those students alone until their answer is stored, as Python's
	// watcher could not run while a checker ran. A quiz switch does not clear
	// it: it counts requests, not quiz state.
	answersBeingChecked map[string]int
}

// tunnelNames are the config values a tunnel status message carries.
type tunnelNames struct {
	server     string
	socketName string
}

// New makes a server and does what create_app did before serving: it makes
// the log file (logs_dir/NNNN.log) and the logger, prepares the SSH tunnel
// keys (it does not connect), loads the quiz (writing static_dir/index.html)
// and makes the quizzes/imgs and quizzes/attach folders. Like the Python
// version it fails when the quiz it has to start cannot be loaded.
//
// The server works on its own copy of cfg. Call Start to run the background
// work, serve Handler, and call Close at the end.
func New(cfg *config.Config, opts Options) (*Server, error) {
	own := copyConfig(cfg)
	s := &Server{
		grace:         opts.Grace,
		checkInterval: opts.CheckInterval,
		flushInterval: opts.FlushInterval,
		heartbeat:     opts.ReviewHeartbeat,
		now:           opts.Now,
		pages:         opts.Pages,
		interfaces:    opts.NetworkInterfaces,
		quizzesDir:    own.Paths.QuizzesDir,
		logsDir:       own.Paths.LogsDir,
		csvDir:        own.Paths.CSVDir,
		staticDir:     own.Paths.StaticDir,
		wifiConfig:    opts.WiFiConfig,
		cfg:           own,
		masterKey:     own.Admin.MasterKey,
		pictureSecret: make([]byte, 32),
		translations:  i18n.Get(own.Language),
		adminSessions: map[string]time.Time{},
		quiz:          emptyQuiz(),
		startSettings: map[string]any{},
		reviewQueue:   review.New[*wsClient, reviewRefs](),

		answersBeingChecked: map[string]int{},
	}
	_, _ = rand.Read(s.pictureSecret) // never fails
	s.executable = opts.Executable
	if s.executable == "" {
		s.executable, _ = os.Executable()
	}
	if s.grace == 0 {
		s.grace = time.Duration(timelimits.GraceSeconds() * float64(time.Second))
	}
	if s.grace < 0 {
		s.grace = 0
	}
	if s.checkInterval <= 0 {
		s.checkInterval = timelimits.CheckInterval()
	}
	if s.flushInterval <= 0 {
		s.flushInterval = DefaultFlushInterval
	}
	if s.heartbeat <= 0 {
		s.heartbeat = DefaultReviewHeartbeat
	}
	if s.now == nil {
		s.now = time.Now
	}
	if s.interfaces == nil {
		s.interfaces = netinfo.Interfaces
	}
	if s.pages == nil {
		dist, err := fs.Sub(web.Dist, "dist")
		if err != nil {
			return nil, err
		}
		s.pages = dist
	}
	s.ctx, s.cancel = context.WithCancel(context.Background())

	var err error
	s.logFile, s.logOut, s.log, err = openLog(s.logsDir, opts.Logger)
	if err != nil {
		s.cancel()
		return nil, fmt.Errorf("create the log file in %s: %w", s.logsDir, err)
	}
	s.log.Info(fmt.Sprintf("=== Server Started - New Log File Created: %s ===", s.logFile))
	s.liveStatsClients = newWSHub("WebSocket", "live stats WebSocket", s.log)
	s.adminClients = newWSHub("admin WebSocket", "admin WebSocket", s.log)
	s.reviewClients = newWSHub("review WebSocket", "review WebSocket", s.log)
	s.transfer = s.newTransferManager()
	s.resetStateLocked()

	s.logStartupEnvironment()
	s.initTunnel()
	if err := s.loadQuestions(); err != nil {
		s.log.Error(fmt.Sprintf("Failed to load the quiz: %v", err))
		s.shutdown()
		return nil, err
	}
	for _, dir := range []string{"imgs", "attach"} {
		if err := os.MkdirAll(filepath.Join(s.quizzesDir, dir), 0o755); err != nil {
			s.shutdown()
			return nil, err
		}
	}
	s.handler = s.routes()
	return s, nil
}

// copyConfig copies the parts of cfg that the server changes, so the
// caller's value stays as it was.
func copyConfig(cfg *config.Config) *config.Config {
	own := *cfg
	own.Admin.TrustedIPs = slices.Clone(cfg.Admin.TrustedIPs)
	own.Registration.Fields = slices.Clone(cfg.Registration.Fields)
	own.Registration.DisabledFields = slices.Clone(cfg.Registration.DisabledFields)
	own.Quizzes = slices.Clone(cfg.Quizzes)
	own.CheckerTemplates = slices.Clone(cfg.CheckerTemplates)
	own.LoadWarnings = slices.Clone(cfg.LoadWarnings)
	if cfg.Tunnel.Config != nil {
		tunnelConfig := *cfg.Tunnel.Config
		own.Tunnel.Config = &tunnelConfig
	}
	return &own
}

// emptyQuiz is the quiz before any quiz file is loaded, with the defaults
// of TestingServer.__init__.
func emptyQuiz() *quiz.Quiz {
	return &quiz.Quiz{
		Data:               map[string]any{},
		Questions:          []quiz.Question{}, // JSON [] like Python's self.questions = []
		Title:              quiz.DefaultTitle,
		ShowRightAnswer:    true,
		ShowFinalList:      true,
		TimeLimit:          timelimits.NoLimit,
		QuestionTimeLimits: map[int]int{},
		ExplanationsHTML:   map[int]string{},
	}
}

// Handler is the HTTP handler with every route of the server.
func (s *Server) Handler() http.Handler { return s.handler }

// LogFile is the path of this server's log file.
func (s *Server) LogFile() string { return s.logFile }

// Logger is the server's logger: its lines go to the log file (and to
// Options.Logger). The desktop version writes its own lines with it, under
// its own name: Logger().With("logger", "webquiz.desktop").
func (s *Server) Logger() *slog.Logger { return s.log }

// Start runs the background work of create_app: the CSV flush every
// Options.FlushInterval (periodic_flush) and the time limit watcher
// (time_limit_watcher).
// It returns at once. The work stops when ctx ends or Close is called. A
// second Start does nothing.
func (s *Server) Start(ctx context.Context) {
	s.startOnce.Do(func() {
		s.loops.Go(func() { s.every(ctx, s.flushInterval, s.flushCSV) })
		s.loops.Go(func() {
			s.every(ctx, s.checkInterval, func() { s.runSafely("check_time_limits", func() error { return s.checkTimeLimits(s.now()) }) })
		})
	})
}

// every calls work every interval until ctx ends or the server closes.
func (s *Server) every(ctx context.Context, interval time.Duration, work func()) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.ctx.Done():
			return
		case <-ticker.C:
			work()
		}
	}
}

// flushCSV writes waiting answers and the users to the CSV files, like one
// round of periodic_flush. The two steps fail on their own.
func (s *Server) flushCSV() {
	s.runSafely("flush_responses_to_csv", s.flushResponsesToCSV)
	s.runSafely("flush_users_to_csv", s.flushUsersToCSV)
}

// runSafely runs one piece of background work and logs its error or panic
// ("Error during <name>: ..."), so the loop goes on, as in Python.
func (s *Server) runSafely(name string, work func() error) {
	defer func() {
		if value := recover(); value != nil {
			s.log.Error(fmt.Sprintf("Error during %s: %v", name, value))
		}
	}()
	if err := work(); err != nil {
		s.log.Error(fmt.Sprintf("Error during %s: %v", name, err))
	}
}

// Close stops the server's own work: the background loops, the WebSocket
// clients and the tunnel. Answers that wait for the 5-second flush are
// written to the CSV files first (Python lost them on exit). Then the log
// file is closed. Close does not stop the HTTP server that serves Handler;
// stop that first. Calling Close again does nothing.
func (s *Server) Close() {
	s.closeOnce.Do(func() {
		s.cancel()
		s.loops.Wait()
		s.flushCSV()
		s.shutdown()
	})
}

// shutdown closes the clients, the tunnel and the log file.
func (s *Server) shutdown() {
	s.cancel()
	if s.liveStatsClients != nil {
		s.liveStatsClients.closeAll()
	}
	if s.adminClients != nil {
		s.adminClients.closeAll()
	}
	if s.reviewClients != nil {
		s.reviewClients.closeAll()
	}
	if s.tunnel != nil {
		s.tunnel.Close()
	}
	if s.logOut != nil {
		_ = s.logOut.close()
	}
}

// withLock runs fn while holding mu. The deferred unlock keeps mu free when
// fn panics: the panic then fails only this request (a 500), as an exception
// did in Python, instead of leaving every later request waiting for mu.
func (s *Server) withLock(fn func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fn()
}

// resetStateLocked is reset_server_state: it forgets every student of the
// previous run. The caller holds mu (or the server is not shared yet).
func (s *Server) resetStateLocked() {
	s.users = map[string]*User{}
	s.userOrder = nil
	s.userResponses = nil
	s.userProgress = map[string]int{}
	s.questionStartTimes = map[string]time.Time{}
	s.currentQuestionIDs = map[string]int{}
	s.quizStartTimes = map[string]time.Time{}
	s.questionReadyTimes = map[string]time.Time{}
	s.userStats = map[string]*userStats{}
	s.userAnswers = map[string][]*answerRecord{}
	s.answerResults = map[string]map[int]*answerResult{}
	s.registrationTokens = map[string]string{}
	s.liveStats = map[string]map[int]liveState{}
	s.forceAllCompleted = false
	if s.reviewQueue != nil {
		s.reviewQueue.Clear() // the review pages stay connected
	}
	s.allResponses = nil
	s.csvRewriteNeeded = false
}

// pyBool writes a boolean like Python's str(): True or False.
func pyBool(b bool) string {
	if b {
		return "True"
	}
	return "False"
}
