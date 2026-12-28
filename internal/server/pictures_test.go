package server_test

import (
	"bytes"
	"encoding/hex"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/chacha20"

	"github.com/oduvan/webquiz-go/internal/testutil"
)

// The page downloads all pictures before the quiz, but nobody can look at
// them, or read their names, until the question opens.
func TestPicturesComeEarlyButLocked(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, testutil.Options{Quizzes: map[string]any{
		"default.yaml": map[string]any{"title": "Quiz", "questions": []any{
			map[string]any{"question": "Q1?", "image": "/imgs/first.png", "options": []any{"A", "B"}, "correct_answer": 0},
			map[string]any{"question": "Q2?", "options": []any{"/imgs/right%20one.png", "/imgs/first.png", "/other/x.png", 5}, "correct_answer": 0},
			map[string]any{"question": "Q3?", "image": "/imgs/missing.png", "options": []any{"A", "B"}, "correct_answer": 0},
		}},
		"other.yaml": map[string]any{"title": "Other", "questions": []any{
			map[string]any{"question": "Other?", "image": "/imgs/other.png", "options": []any{"A", "B"}, "correct_answer": 0},
		}},
	}})
	files := map[string]string{"/imgs/first.png": "first picture", "/imgs/right%20one.png": "the right one"}
	writeFile(t, filepath.Join(ts.QuizzesDir, "imgs", "first.png"), files["/imgs/first.png"])
	writeFile(t, filepath.Join(ts.QuizzesDir, "imgs", "right one.png"), files["/imgs/right%20one.png"])
	writeFile(t, filepath.Join(ts.QuizzesDir, "imgs", "other.png"), "a picture of another quiz")
	ts.PostJSON(t, "/api/admin/switch-quiz", map[string]any{"quiz_filename": "default.yaml"}, testutil.WithCookies(login(t, ts)...)) // the quiz page is written now

	// Before the registration
	html := ts.GetJSON(t, "/").Text()
	if strings.Contains(html, ".png") {
		t.Errorf("the page names the pictures:\n%s", html)
	}
	ids, _ := pageBoot(t, html)["pictures"].([]any)
	if len(ids) != 2 { // first.png is used twice, missing.png does not exist
		t.Fatalf("pictures in the boot data: %v", ids)
	}
	downloaded := map[string][]byte{}
	for _, id := range ids {
		res := ts.GetJSON(t, "/api/picture/"+id.(string))
		if res.Status != 200 || res.Header.Get("Content-Type") != "application/octet-stream" {
			t.Errorf("picture %v: %d %s", id, res.Status, res.Header.Get("Content-Type"))
		}
		for _, content := range files {
			if res.Text() == content {
				t.Errorf("picture %v is not locked", id)
			}
		}
		if cache := res.Header.Get("Cache-Control"); !strings.Contains(cache, "immutable") {
			t.Errorf("a reload asks for the picture again: Cache-Control %q", cache)
		}
		downloaded[id.(string)] = res.Body
	}
	for _, id := range []string{"first.png", "other.png", "0123456789abcdef0123456789abcdef"} {
		if res := ts.GetJSON(t, "/api/picture/"+id); res.Status != 404 {
			t.Errorf("/api/picture/%s: %d", id, res.Status)
		}
	}

	// Each question brings the keys of its own pictures
	userID := ts.RegisterStudent(t, "Anna")
	for i, want := range [][]string{{"/imgs/first.png"}, {"/imgs/first.png", "/imgs/right%20one.png"}} {
		if early := ts.PostJSON(t, "/api/question-start", map[string]any{"user_id": userID, "question_id": i + 2}); strings.Contains(early.Text(), "pictures") {
			t.Errorf("keys before question %d opens: %s", i+2, early.Body)
		}
		reply := startQuestion(t, ts, userID, i+1)
		pictures, _ := reply["pictures"].(map[string]any)
		if len(pictures) != len(want) {
			t.Fatalf("pictures of question %d: %v", i+1, reply)
		}
		for _, path := range want {
			picture := pictures[path].(map[string]any)
			key, _ := hex.DecodeString(picture["key"].(string))
			cipher, err := chacha20.NewUnauthenticatedCipher(key, make([]byte, chacha20.NonceSize))
			if err != nil {
				t.Fatal(err)
			}
			data := append([]byte{}, downloaded[picture["id"].(string)]...)
			cipher.XORKeyStream(data, data)
			if string(data) != files[path] {
				t.Errorf("%s unlocked: %q", path, data)
			}
		}
		answerOK(t, ts, userID, i+1, 0)
	}
}

// A broken download goes on from the byte where it stopped.
func TestPictureDownloadGoesOn(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, testutil.Options{Quizzes: map[string]any{
		"default.yaml": map[string]any{"title": "Quiz", "questions": []any{
			map[string]any{"question": "Q1?", "image": "/imgs/big.png", "options": []any{"A", "B"}, "correct_answer": 0},
		}},
	}})
	file := filepath.Join(ts.QuizzesDir, "imgs", "big.png")
	writeFile(t, file, strings.Repeat("0123456789", 20_000))
	picture := func() string {
		ids := ts.PostJSON(t, "/api/register", map[string]any{"username": "Student " + t.Name() + time.Now().String()}).JSON(t)["question_pictures"].(map[string]any)["1"].([]any)
		if len(ids) != 1 {
			t.Fatalf("pictures of question 1: %v", ids)
		}
		return "/api/picture/" + ids[0].(string)
	}
	address := picture()
	whole := ts.GetJSON(t, address)
	for _, from := range []int{0, 1, 63, 64, 65, 100_001, 199_999} {
		rest := ts.GetJSON(t, address, testutil.WithHeader("Range", fmt.Sprintf("bytes=%d-", from)))
		if rest.Status != 206 || !bytes.Equal(rest.Body, whole.Body[from:]) {
			t.Errorf("from byte %d: status %d, %d bytes", from, rest.Status, len(rest.Body))
		}
	}

	// A new file with the same name gets a new id and a new key
	writeFile(t, file, strings.Repeat("9876543210", 20_000))
	if res := ts.GetJSON(t, address); res.Status != 404 {
		t.Errorf("the old picture: %d", res.Status)
	}
	if again := ts.GetJSON(t, picture()); again.Status != 200 || bytes.Equal(again.Body, whole.Body) {
		t.Errorf("the new picture: %d", again.Status)
	}
}

// After a reload the page asks whether time already runs for the student.
func TestClockRunning(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		limit         any
		afterTheFirst bool // the clock while the student is between two questions
	}{
		"whole quiz":   {map[string]any{"whole_quiz": 60}, true},
		"per question": {map[string]any{"per_question": 60}, false},
		"no limit":     {nil, false},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			quiz := map[string]any{"title": "Quiz", "questions": []any{
				map[string]any{"question": "Q1?", "options": []any{"A", "B"}, "correct_answer": 0},
				map[string]any{"question": "Q2?", "options": []any{"A", "B"}, "correct_answer": 0},
			}}
			if test.limit != nil {
				quiz["time_limit"] = test.limit
			}
			ts := testutil.StartServer(t, testutil.Options{Quizzes: map[string]any{"default.yaml": quiz}})
			userID := ts.RegisterStudent(t, "Anna")
			check := func(when string, want bool) {
				t.Helper()
				if got := ts.GetJSON(t, "/api/verify-user/"+userID).JSON(t)["clock_running"]; got != want {
					t.Errorf("%s: clock_running %v, want %v", when, got, want)
				}
			}
			check("before the first question", false)
			startQuestion(t, ts, userID, 1)
			check("on the first question", true)
			answerOK(t, ts, userID, 1, 0)
			check("after the first answer", test.afterTheFirst)
		})
	}
}
