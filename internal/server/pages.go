package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"github.com/oduvan/webquiz-go/internal/netinfo"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/oduvan/webquiz-go/internal/config"
	"github.com/oduvan/webquiz-go/internal/i18n"
	"github.com/oduvan/webquiz-go/internal/pyval"
	"github.com/oduvan/webquiz-go/internal/quiz"
	"github.com/oduvan/webquiz-go/internal/timelimits"
	"github.com/oduvan/webquiz-go/internal/version"
)

// The pages are the HTML files of the web build (web/dist). Each has two
// markers that the server fills in: the title, HTML-escaped, and the boot
// data, JSON in which <, > and & are written as <, > and & so
// that text like "</script>" cannot end the script. The structs below are
// the boot data of each page; web/src/shared/boot.ts has the same shapes.
//
// They carry what the Python templates got through {{PLACEHOLDERS}} and the
// JavaScript constants injected into admin.html and files.html.

// The page files of the web build.
const (
	quizPageFile      = "index.html"
	adminPageFile     = "admin.html"
	filesPageFile     = "files.html"
	liveStatsPageFile = "live-stats.html"
	csvTablePageFile  = "csv-table.html"
	reviewPageFile    = "review.html"
)

// The states of the quiz page.
const (
	quizStateQuiz              = "quiz"                    // a quiz runs
	quizStateSelectionRequired = "quiz_selection_required" // several quizzes and no default.yaml
)

// The page titles of the Python templates.
const (
	selectionPageTitle = "WebQuiz - Admin Selection Required"
	adminPageTitle     = "Панель Адміністратора WebQuiz"
	filesPageTitle     = "WebQuiz File Manager"
	liveStatsPageTitle = "WebQuiz Live Stats"
	csvTablePageTitle  = "CSV Table - WebQuiz"
)

// QuizBoot is the boot data of the quiz page: the file static_dir/index.html,
// written when a quiz starts and served at "/". Python built the same page
// from templates/index.html (create_default_index_html), or wrote
// templates/quiz_selection_required.html instead.
type QuizBoot struct {
	// State is "quiz", or "quiz_selection_required" when several quiz files
	// exist and none is default.yaml: the page then asks the admin to choose
	// one in the admin panel. Python also listed the files there (QUIZ_LIST);
	// everybody sees this page, so the names stay in the admin panel.
	State        string            `json:"state"`
	Language     string            `json:"language"`     // the interface language: "uk" or "en"
	Translations map[string]string `json:"translations"` // TRANSLATIONS_JSON: every text of translations.py
	Version      string            `json:"version"`      // WEBQUIZ_VERSION

	// Python's page also held all questions (QUESTIONS_DATA), so everybody could
	// read them before the registration. Now question-start gives them one by one.
	// Only the pictures come early, locked (see pictures.go): these are their ids.
	Pictures           []string            `json:"pictures"`
	Title              string              `json:"title"`               // QUIZ_TITLE: shown as plain text
	UsernameLabel      string              `json:"username_label"`      // USERNAME_LABEL: config label or the translated one
	RegistrationFields []RegistrationField `json:"registration_fields"` // REGISTRATION_FIELDS: the extra fields of the form
	ShowRightAnswer    bool                `json:"show_right_answer"`   // SHOW_RIGHT_ANSWER
	ShowFinalList      bool                `json:"show_final_list"`     // SHOW_FINAL_LIST
	QuizTimeLimit      int                 `json:"quiz_time_limit"`     // QUIZ_TIME_LIMIT: whole-quiz seconds, 0 = none
}

// RegistrationField is an extra field of the registration form. Name is the
// key the student's value is sent under: the label in lower case with "_"
// for spaces.
type RegistrationField struct {
	Label string `json:"label"`
	Name  string `json:"name"`
}

// AdminBoot is the boot data of the admin page (/admin/): the constants
// Python injected into admin.html, plus the project addresses. The page is
// sent before the login, so the downloadable quizzes (DOWNLOADABLE_QUIZZES)
// are not here: their links lead to quiz files with the answers. They come
// with the quiz list (adminListQuizzes).
type AdminBoot struct {
	IsTrustedIP     bool        `json:"is_trusted_ip"`     // IS_TRUSTED_IP: log in without the key
	NetworkInfo     NetworkInfo `json:"network_info"`      // NETWORK_INFO
	Version         string      `json:"version"`           // WEBQUIZ_VERSION
	TunnelPublicKey string      `json:"tunnel_public_key"` // TUNNEL_PUBLIC_KEY: "" without a tunnel
	// RepoURL and PagesURL are internal/version's addresses: release
	// downloads, the "new version" check and the online docs. The Python page
	// had its own addresses in the code; the Go project keeps them in one place.
	RepoURL  string `json:"repo_url"`
	PagesURL string `json:"pages_url"`
}

// NetworkInfo lists the addresses where students reach the quiz.
type NetworkInfo struct {
	URLs []NetworkURL `json:"urls"`
}

// NetworkURL is one address: label "Network Access (<ip>)" and the URL made
// from server.url_format.
type NetworkURL struct {
	Label   string `json:"label"`
	QuizURL string `json:"quiz_url"`
}

// DownloadableQuizInfo is an entry of the config's "quizzes" list without
// its auth_header_token.
type DownloadableQuizInfo struct {
	Name         string `json:"name"`
	DownloadPath string `json:"download_path"`
	Folder       string `json:"folder"`
}

// FilesBoot is the boot data of the file manager (/files/). The page is sent
// before the login, so it only says which tabs there are. Python also put the
// config file into the page (CONFIG_CONTENT, CONFIG_PATH, CONFIG_DATA); here
// it comes from GET /api/admin/config after the login.
type FilesBoot struct {
	IsTrustedIP bool `json:"is_trusted_ip"` // IS_TRUSTED_IP
	Config      bool `json:"config"`        // show the Config tab: the server has a config file
	WiFi        bool `json:"wifi"`          // show the Wi-Fi tab (Options.WiFiConfig)
}

// LiveStatsBoot is the boot data of the live stats page (/live-stats/). The
// page logs in like the admin panel and gets everything over its WebSocket.
type LiveStatsBoot struct {
	IsTrustedIP bool `json:"is_trusted_ip"` // no master key needed
}

// CSVTableBoot is the boot data of the CSV table page (/files/csv/{name}).
// The page reads the file name from its own address.
type CSVTableBoot struct{}

// ReviewBoot is the boot data of the review page (/review/), where teachers
// mark answers to manual_check questions right or wrong. The page holds no
// answers: it logs in like the admin panel and gets them over /ws/review.
type ReviewBoot struct {
	IsTrustedIP  bool              `json:"is_trusted_ip"` // IS_TRUSTED_IP: no master key needed
	Language     string            `json:"language"`      // the interface language: "uk" or "en"
	Translations map[string]string `json:"translations"`  // TRANSLATIONS_JSON: the review_* texts and the others
	Version      string            `json:"version"`       // WEBQUIZ_VERSION
}

// The two markers of a built page.
const (
	titleMarker = "<title>__WEBQUIZ_TITLE__</title>"
	bootOpen    = `<script id="webquiz-boot" type="application/json">`
	bootMarker  = bootOpen + "__WEBQUIZ_BOOT__</script>"
)

// templateErrorHTML is templates/template_error.html of the Python version,
// unchanged: the page shown when a page of the web build is missing.
const templateErrorHTML = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>WebQuiz Testing System</title>
    <style>
        body { font-family: Arial, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
        .container { background: white; padding: 30px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
        button { background: #007bff; color: white; border: none; padding: 10px 20px; border-radius: 5px; cursor: pointer; }
        input { padding: 10px; width: 300px; margin: 10px 0; border: 1px solid #ddd; border-radius: 3px; }
        .hidden { display: none; }
    </style>
</head>
<body>
    <div class="container">
        <h1>WebQuiz Testing System</h1>
        <div id="error">
            <h2>Template Error</h2>
            <p>Unable to load the full interface template. Please ensure the WebQuiz package is properly installed.</p>
            <p>You can manually create an index.html file in the static directory with your custom interface.</p>
        </div>
    </div>
</body>
</html>
`

// renderPage makes a page from a page file of the web build: the title
// marker gets the escaped title and the boot marker the boot data. With
// absoluteAssets the page loads /assets/ instead of ./assets/ (the admin
// pages, which live below "/"). When the page file is missing or has no
// markers, it returns the template error page and an error for the log.
func renderPage(pages fs.FS, file, title string, boot any, absoluteAssets bool) ([]byte, error) {
	template, err := fs.ReadFile(pages, file)
	if err != nil {
		return []byte(templateErrorHTML), fmt.Errorf("Failed to load template %s: %w", file, err)
	}
	html := string(template)
	if !strings.Contains(html, titleMarker) || !strings.Contains(html, bootMarker) {
		return []byte(templateErrorHTML), fmt.Errorf("Failed to load template %s: the page has no title or boot marker", file)
	}
	bootJSON, err := json.Marshal(boot) // escapes <, > and & as <, >, &
	if err != nil {
		return nil, err
	}
	if absoluteAssets {
		// Only the page file is rewritten, before the title and the data go in.
		html = strings.NewReplacer(`src="./assets/`, `src="/assets/`, `href="./assets/`, `href="/assets/`).Replace(html)
	}
	html = strings.NewReplacer(
		titleMarker, "<title>"+escapeHTMLText(title)+"</title>",
		bootMarker, bootOpen+string(bootJSON)+"</script>",
	).Replace(html)
	return []byte(html), nil
}

var textEscaper = strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")

// escapeHTMLText is Python's html.escape(text, quote=False).
func escapeHTMLText(text string) string { return textEscaper.Replace(text) }

// registrationFieldName is the key of a registration field:
// field_label.lower().replace(" ", "_").
func registrationFieldName(label string) string {
	return strings.ReplaceAll(strings.ToLower(label), " ", "_")
}

// interfaceLanguage is the language the texts come in: cfg.language when
// translations.py has it, else Ukrainian (get_translations' fallback).
func interfaceLanguage(language string) string {
	if slices.Contains(i18n.Languages, language) {
		return language
	}
	return i18n.Default
}

// clientQuestion is a question as the page gets it, without the answer: for a
// choice question its options, is_multiple_choice and (for several answers)
// min_correct; for a text question (Question.IsText) type "text" and
// default_value. Every question has id, points and time_limit (effective
// seconds, 0 = none); question, image and file only when set (file as
// "/attach/<name>").
func clientQuestion(q *quiz.Quiz, question quiz.Question) map[string]any {
	item := map[string]any{
		"id":         question.ID(),
		"points":     question.Points(),
		"time_limit": q.QuestionTimeLimits[question.ID()],
	}
	if question.IsText() {
		item["type"] = "text"
		item["default_value"] = valueOr(question, "default_value", "")
	} else {
		item["options"] = question["options"]
		item["is_multiple_choice"] = question.IsMultipleChoice()
		if question.IsMultipleChoice() {
			minCorrect, ok := question["min_correct"]
			if !ok {
				correct, _ := pyval.List(question["correct_answer"])
				minCorrect = len(correct)
			}
			item["min_correct"] = minCorrect
		}
	}
	if text, ok := question["question"]; ok && pyval.Truthy(text) {
		item["question"] = text
	}
	if image, ok := question["image"]; ok && pyval.Truthy(image) {
		item["image"] = image
	}
	if file := question.File(); file != "" {
		item["file"] = file
	}
	return item
}

// wholeQuizSeconds is _whole_quiz_seconds: the whole-quiz limit, 0 when the
// quiz has none.
func wholeQuizSeconds(q *quiz.Quiz) int {
	if q.TimeLimit.Mode == timelimits.ModeWholeQuiz {
		return q.TimeLimit.Seconds
	}
	return 0
}

// quizBootLocked is the boot data of the quiz page for the running quiz.
// The caller holds mu.
func (s *Server) quizBootLocked() QuizBoot {
	usernameLabel := s.translations["username_label"]
	if s.cfg.Registration.UsernameLabel != "" {
		usernameLabel = s.cfg.Registration.UsernameLabel
	}
	fields := make([]RegistrationField, 0, len(s.cfg.Registration.Fields))
	for _, label := range s.cfg.Registration.Fields {
		fields = append(fields, RegistrationField{Label: label, Name: registrationFieldName(label)})
	}
	return QuizBoot{
		State:              quizStateQuiz,
		Language:           interfaceLanguage(s.cfg.Language),
		Translations:       s.translations,
		Version:            version.Version,
		Title:              s.quiz.Title,
		Pictures:           s.pictureIDsLocked(),
		UsernameLabel:      usernameLabel,
		RegistrationFields: fields,
		ShowRightAnswer:    s.quiz.ShowRightAnswer,
		ShowFinalList:      s.quiz.ShowFinalList,
		QuizTimeLimit:      wholeQuizSeconds(s.quiz),
	}
}

// writeQuizPageLocked is create_default_index_html: it writes the quiz page
// of the running quiz to static_dir/index.html. The caller holds mu.
func (s *Server) writeQuizPageLocked() error {
	boot := s.quizBootLocked()
	page, err := renderPage(s.pages, quizPageFile, boot.Title, boot, false)
	if err != nil && page == nil {
		return err
	}
	if err != nil {
		s.log.Warn(err.Error())
	}
	return s.writeIndex(page)
}

// writeSelectionPageLocked is create_admin_selection_page: the quiz page
// says that the admin must choose a quiz. The caller holds mu.
func (s *Server) writeSelectionPageLocked() error {
	boot := s.quizBootLocked()
	boot.State = quizStateSelectionRequired
	boot.Title = ""
	page, err := renderPage(s.pages, quizPageFile, selectionPageTitle, boot, false)
	if err != nil && page == nil {
		return err
	}
	if err != nil {
		s.log.Warn(err.Error())
	}
	if err := s.writeIndex(page); err != nil {
		return err
	}
	s.log.Info(fmt.Sprintf("Created admin selection page: %s", filepath.Join(s.staticDir, "index.html")))
	return nil
}

// writeIndex writes static_dir/index.html.
func (s *Server) writeIndex(page []byte) error {
	if err := os.MkdirAll(s.staticDir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(s.staticDir, "index.html"), page, 0o644)
}

// servePage renders and sends one of the admin pages.
func (s *Server) servePage(w http.ResponseWriter, file, title string, boot any) error {
	page, err := renderPage(s.pages, file, title, boot, true)
	if err != nil && page == nil {
		return err
	}
	if err != nil {
		s.log.Warn(err.Error())
	}
	writeHTML(w, http.StatusOK, page)
	return nil
}

// serveAdminPage is serve_admin_page (/admin/).
func (s *Server) serveAdminPage(w http.ResponseWriter, r *http.Request) error {
	trusted := s.isTrustedIP(getClientIP(r))
	var serverConfig config.ServerConfig
	var publicKeyPath string
	s.withLock(func() {
		serverConfig = s.cfg.Server
		publicKeyPath = s.cfg.Tunnel.PublicKey
	})

	boot := AdminBoot{
		IsTrustedIP:     trusted,
		NetworkInfo:     NetworkInfo{URLs: s.networkURLs(serverConfig)},
		Version:         version.Version,
		TunnelPublicKey: s.tunnelPublicKey(publicKeyPath),
		RepoURL:         version.RepoURL,
		PagesURL:        version.PagesURL,
	}
	return s.servePage(w, adminPageFile, adminPageTitle, boot)
}

// networkURLs are the addresses for other devices: server.url_format with
// {IP} and {PORT} filled in for every network interface, ":80/" removed.
func (s *Server) networkURLs(serverConfig config.ServerConfig) []NetworkURL {
	urls := []NetworkURL{}
	for _, ip := range s.interfaces(serverConfig.IncludeIPv6) {
		url := netinfo.FormatURL(serverConfig.URLFormat, ip, serverConfig.Port)
		urls = append(urls, NetworkURL{Label: fmt.Sprintf("Network Access (%s)", ip), QuizURL: url})
	}
	return urls
}

// tunnelPublicKey is the text of the tunnel's public key file, or "" when
// there is no tunnel or no key yet.
func (s *Server) tunnelPublicKey(path string) string {
	if s.tunnel == nil || path == "" {
		return ""
	}
	path = config.ResolvePath(path)
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return ""
	}
	if err != nil {
		s.log.Error(fmt.Sprintf("Error reading tunnel public key: %v", err))
		return ""
	}
	return pyval.Strip(string(data))
}

// serveFilesPage is serve_files_page (/files/).
func (s *Server) serveFilesPage(w http.ResponseWriter, r *http.Request) error {
	boot := FilesBoot{IsTrustedIP: s.isTrustedIP(getClientIP(r)), WiFi: s.wifiConfig != ""}
	s.withLock(func() { boot.Config = s.cfg.ConfigPath != "" })
	return s.servePage(w, filesPageFile, filesPageTitle, boot)
}

// serveLiveStatsPage is serve_live_stats_page (/live-stats/).
func (s *Server) serveLiveStatsPage(w http.ResponseWriter, r *http.Request) error {
	return s.servePage(w, liveStatsPageFile, liveStatsPageTitle, LiveStatsBoot{IsTrustedIP: s.isTrustedIP(getClientIP(r))})
}

// serveReviewPage is serve_review_page (/review/). Its title is the
// review_title text of the config language.
func (s *Server) serveReviewPage(w http.ResponseWriter, r *http.Request) error {
	trusted := s.isTrustedIP(getClientIP(r))
	var boot ReviewBoot
	s.withLock(func() {
		boot = ReviewBoot{
			IsTrustedIP:  trusted,
			Language:     interfaceLanguage(s.cfg.Language),
			Translations: s.translations,
			Version:      version.Version,
		}
	})
	return s.servePage(w, reviewPageFile, boot.Translations["review_title"], boot)
}

// serveCSVTablePage is serve_csv_table_page (/files/csv/{filename}).
func (s *Server) serveCSVTablePage(w http.ResponseWriter, _ *http.Request) error {
	return s.servePage(w, csvTablePageFile, csvTablePageTitle, CSVTableBoot{})
}
