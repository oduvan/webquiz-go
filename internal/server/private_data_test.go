package server_test

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/oduvan/webquiz-go/internal/testutil"
)

// What a device on the local network gets without the master key. WebQuiz 1.19
// gave such a device the whole config file, the live stats with the right
// answers, the admin messages and the names of all quizzes and pictures.

// secret marks every private value of the test server.
const secret = "PRIVATE"

// serverWithSecrets is a server that has something private in every place: the
// config, the running quiz, a quiz for another day, the pictures, the results,
// the log and a student who waits for approval.
func serverWithSecrets(t *testing.T) *testutil.TestServer {
	t.Helper()
	ts := testutil.StartServer(t, testutil.Options{
		Config: map[string]any{
			"admin":        map[string]any{"master_key": secret + "-key"},
			"registration": map[string]any{"approve": true, "fields": []any{"Grade"}},
			"quizzes": []any{map[string]any{
				"name": secret + " archive", "download_path": "https://example.com/" + secret + ".zip", "folder": "a/", "auth_header_token": secret + "-token",
			}},
		},
		Quizzes: map[string]any{
			"default.yaml": map[string]any{"title": "Today", "questions": []any{
				map[string]any{"question": "Q1?", "options": []any{"A", "B"}, "correct_answer": 1, "explanation": secret + " explanation"},
				map[string]any{"question": "Q2?", "checker": "assert user_answer == '" + secret + "'", "correct_value": secret + " answer"},
			}},
			secret + "-tomorrow.yaml": map[string]any{"title": secret + " title", "questions": []any{
				map[string]any{"question": secret + "?", "options": []any{"A", "B"}, "correct_answer": 0},
			}},
		},
	})
	writeFile(t, filepath.Join(ts.QuizzesDir, "imgs", secret+".png"), "png")
	writeFile(t, filepath.Join(ts.QuizzesDir, "attach", secret+".txt"), "text")
	writeFile(t, filepath.Join(ts.CSVDir, "answers.csv"), secret+" results")
	res := ts.PostJSON(t, "/api/register", map[string]any{"username": secret + " student", "grade": secret + " grade"})
	if res.Status != 200 {
		t.Fatalf("register: %d %s", res.Status, res.Body)
	}
	return ts
}

func TestNoAddressGivesPrivateDataWithoutTheKey(t *testing.T) {
	t.Parallel()
	ts := serverWithSecrets(t)
	paths := []string{
		"/imgs", "/imgs/", "/attach", "/attach/", "/index.html", "/webquiz.yaml", "/quizzes/default.yaml", "/logs/", "/data/",
		"/api/admin/config", "/api/files/wifi", "/api/files/wifi/text", "/api/files/wifi/networks/school/text", "/api/files/csv/view/answers.csv", "/api/files/csv/download/answers.csv",
		"/api/files/quizzes/view/default.yaml", "/api/admin/quiz/default.yaml",
	}
	for _, r := range pythonRoutes {
		if r.method == "GET" {
			paths = append(paths, r.path)
		}
	}
	for _, path := range paths {
		for _, opts := range [][]testutil.RequestOption{
			{testutil.FromIP("192.168.1.77")},
			{testutil.FromIP("192.168.1.77"), testutil.WithHeader("Cookie", "admin_session=not-a-session")},
		} {
			res := ts.Do(t, "GET", path, nil, opts...)
			if strings.Contains(res.Text(), secret) {
				t.Errorf("GET %s (%d) gives private data:\n%s", path, res.Status, res.Body)
			}
		}
	}
}

// dialSocket opens a WebSocket with these headers and returns the status of a
// refused one (101 for an open one).
func dialSocket(t *testing.T, ts *testutil.TestServer, path string, header http.Header) int {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, res, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(ts.URL, "http")+path, &websocket.DialOptions{HTTPHeader: header})
	if err == nil {
		conn.CloseNow()
	}
	if res == nil {
		t.Fatalf("dial %s: %v", path, err)
	}
	return res.StatusCode
}

var adminSockets = []string{"/ws/live-stats", "/ws/admin", "/ws/review"}

func TestAdminSocketsNeedTheKey(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, testutil.Options{Config: map[string]any{
		"admin": map[string]any{"trusted_ips": []any{"192.168.1.50"}},
	}})
	cookie := sessionHeader(t, ts).Get("Cookie")
	for _, path := range adminSockets {
		for _, c := range []struct {
			name, ip, cookie string
			status           int
		}{
			{"no session", "192.168.1.77", "", 401},
			{"wrong session", "192.168.1.77", "admin_session=nothing", 401},
			{"session", "192.168.1.77", cookie, 101},
			{"trusted address", "192.168.1.50", "", 101},
			{"session from the internet", "8.8.8.8", cookie, 403},
		} {
			header := http.Header{"X-Forwarded-For": {c.ip}}
			if c.cookie != "" {
				header.Set("Cookie", c.cookie)
			}
			if got := dialSocket(t, ts, path, header); got != c.status {
				t.Errorf("%s with %s: %d, want %d", path, c.name, got, c.status)
			}
		}
	}
}

// The computer with WebQuiz is trusted by default, so any website that is open
// in its browser could read the sockets (browsers let a page connect to any
// address). Only WebQuiz's own pages may.
func TestSocketsRefuseOtherWebsites(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, testutil.Options{Config: map[string]any{
		"admin": map[string]any{"trusted_ips": []any{"127.0.0.1"}},
	}})
	for _, path := range adminSockets {
		for _, c := range []struct {
			name, origin, host string
			status             int
		}{
			{"another website", "https://evil.example", "", 403},
			{"a file or a sandboxed frame", "null", "", 403},
			{"a page of this server", ts.URL, "", 101},
			{"not a browser", "", "", 101},
			// The nginx of the Raspberry Pi image passes the name without the port.
			{"a page behind a proxy that drops the port", "http://192.168.1.5:8000", "192.168.1.5", 101},
			{"IPv6", "http://[fe80::1]:8080", "[fe80::1]:8080", 101},
		} {
			header := http.Header{}
			if c.origin != "" {
				header.Set("Origin", c.origin)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			conn, res, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(ts.URL, "http")+path, &websocket.DialOptions{HTTPHeader: header, Host: c.host})
			cancel()
			if err == nil {
				conn.CloseNow()
			}
			if res == nil {
				t.Fatalf("%s from %s: %v", path, c.name, err)
			}
			if res.StatusCode != c.status {
				t.Errorf("%s from %s: %d, want %d", path, c.name, res.StatusCode, c.status)
			}
		}
	}
}

// After the login the pages ask for what is not in them any more.
func TestPrivateDataComesAfterTheLogin(t *testing.T) {
	t.Parallel()
	ts := serverWithSecrets(t)
	admin := ts.AdminClient(t, secret+"-key")

	res := admin.GetJSON(t, "/api/admin/config")
	body := res.JSON(t)
	if res.Status != 200 || body["config_path"] != ts.ConfigPath || body["config_content"] != readFile(t, ts.ConfigPath) {
		t.Errorf("config: %d %s", res.Status, res.Body)
	}
	if data, _ := body["config_data"].(map[string]any); jsonText(data["registration"]) != `{"approve":true,"fields":["Grade"]}` {
		t.Errorf("config_data %v", body["config_data"])
	}

	res = admin.GetJSON(t, "/api/admin/list-quizzes")
	want := `[{"download_path":"https://example.com/PRIVATE.zip","folder":"a/","name":"PRIVATE archive"}]`
	if got := jsonText(res.JSON(t)["downloadable_quizzes"]); got != want {
		t.Errorf("downloadable_quizzes %s", got)
	}
	if strings.Contains(res.Text(), secret+"-token") {
		t.Error("the token of a downloadable quiz must stay on the server")
	}
}
