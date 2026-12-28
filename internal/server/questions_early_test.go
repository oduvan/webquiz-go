package server_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/oduvan/webquiz-go/internal/testutil"
)

// Students must not see a question before it is their turn. The page of the
// Python version held all questions of the quiz, before the registration.

// studentQuestions registers a student who goes through the whole quiz, and
// returns the questions as the server gave them, one by one.
func studentQuestions(t *testing.T, ts *testutil.TestServer) []any {
	t.Helper()
	res := ts.PostJSON(t, "/api/register", map[string]any{"username": "Reader of all questions"})
	if res.Status != 200 {
		t.Fatalf("register: %d %s", res.Status, res.Body)
	}
	student := res.JSON(t)
	ids, ok := student["question_ids"].([]any)
	if !ok {
		t.Fatalf("no question_ids in %s", res.Body)
	}
	questions := []any{}
	for _, id := range ids {
		res := ts.PostJSON(t, "/api/question-start", map[string]any{"user_id": student["user_id"], "question_id": id})
		question, ok := res.JSON(t)["question"].(map[string]any)
		if res.Status != 200 || !ok {
			t.Fatalf("question-start %v: %d %s", id, res.Status, res.Body)
		}
		questions = append(questions, question)
		var answer any = 0
		if question["type"] == "text" {
			answer = "x"
		} else if question["is_multiple_choice"] == true {
			answer = []any{0}
		}
		if res := ts.PostJSON(t, "/api/submit-answer", map[string]any{"user_id": student["user_id"], "question_id": id, "selected_answer": answer}); res.Status != 200 {
			t.Fatalf("submit-answer %v: %d %s", id, res.Status, res.Body)
		}
	}
	return questions
}

// quizOfSecrets has questions Secret1? to Secret4?.
func quizOfSecrets(extra map[string]any) testutil.Options {
	questions := []any{}
	for i := 1; i <= 4; i++ {
		questions = append(questions, map[string]any{
			"question": fmt.Sprintf("Secret%d?", i), "image": fmt.Sprintf("/imgs/Secret%d.png", i), "file": fmt.Sprintf("Secret%d.txt", i),
			"options": []any{fmt.Sprintf("Secret%d A", i), fmt.Sprintf("Secret%d B", i)}, "correct_answer": 0,
		})
	}
	quiz := map[string]any{"title": "Quiz", "questions": questions}
	for key, value := range extra {
		quiz[key] = value
	}
	return testutil.Options{Quizzes: map[string]any{"default.yaml": quiz}}
}

func TestPageHoldsNoQuestions(t *testing.T) {
	t.Parallel()
	ts := testutil.StartServer(t, quizOfSecrets(nil))
	if html := ts.GetJSON(t, "/").Text(); strings.Contains(html, "Secret") {
		t.Errorf("the page has questions before the registration:\n%s", html)
	}
}

// question-start gives the student's next question and the ones already
// answered (a page that is behind), and nothing about the others.
func TestQuestionsComeOneByOne(t *testing.T) {
	t.Parallel()
	for _, shuffled := range []bool{false, true} {
		t.Run(fmt.Sprintf("shuffled=%v", shuffled), func(t *testing.T) {
			t.Parallel()
			ts := testutil.StartServer(t, quizOfSecrets(map[string]any{"randomize_questions": shuffled}))
			res := ts.PostJSON(t, "/api/register", map[string]any{"username": "Anna"})
			if strings.Contains(res.Text(), "Secret") {
				t.Errorf("register gives questions: %s", res.Body)
			}
			student := res.JSON(t)
			ids := student["question_ids"].([]any)
			if len(ids) != 4 || shuffled && jsonText(ids) != jsonText(student["question_order"]) || !shuffled && jsonText(ids) != "[1,2,3,4]" {
				t.Fatalf("register: %s", res.Body)
			}
			for turn, current := range ids {
				if verify := ts.GetJSON(t, "/api/verify-user/"+student["user_id"].(string)); strings.Contains(verify.Text(), "Secret") ||
					jsonText(verify.JSON(t)["question_ids"]) != jsonText(ids) {
					t.Errorf("verify-user: %s", verify.Body)
				}
				for i, id := range ids {
					res := ts.PostJSON(t, "/api/question-start", map[string]any{"user_id": student["user_id"], "question_id": id})
					if i > turn {
						if res.Text() != `{"status":"success"}` {
							t.Errorf("question %v on turn %d: %s", id, turn+1, res.Body)
						}
						continue
					}
					if question, _ := res.JSON(t)["question"].(map[string]any); question["question"] != fmt.Sprintf("Secret%v?", id) {
						t.Errorf("question %v on turn %d: %s", id, turn+1, res.Body)
					}
					if strings.Contains(res.Text(), "correct_answer") {
						t.Errorf("question-start gives the right answer: %s", res.Body)
					}
				}
				ts.PostJSON(t, "/api/submit-answer", map[string]any{"user_id": student["user_id"], "question_id": current, "selected_answer": 1})
			}
		})
	}
}

// A student who waits for the teacher's approval gets no question, and
// cannot answer one: the reply to an answer can hold the right answer.
func TestNoQuestionsBeforeTheApproval(t *testing.T) {
	t.Parallel()
	opts := quizOfSecrets(nil)
	opts.Config = map[string]any{"language": "en", "registration": map[string]any{"approve": true}}
	ts := testutil.StartServer(t, opts)
	res := ts.PostJSON(t, "/api/register", map[string]any{"username": "Anna"})
	userID := res.JSON(t)["user_id"].(string)
	start := func() *testutil.Response {
		return ts.PostJSON(t, "/api/question-start", map[string]any{"user_id": userID, "question_id": 1})
	}
	answer := func() *testutil.Response {
		return ts.PostJSON(t, "/api/submit-answer", map[string]any{"user_id": userID, "question_id": 1, "selected_answer": 1})
	}
	const refused = `{"error":"You have not been approved yet. Please wait."}`
	for name, res := range map[string]*testutil.Response{"question-start": start(), "submit-answer": answer()} {
		if res.Status != 403 || res.Text() != refused {
			t.Errorf("%s before the approval: %d %s", name, res.Status, res.Body)
		}
	}
	if verify := ts.GetJSON(t, "/api/verify-user/"+userID); strings.Contains(verify.Text(), "Secret") {
		t.Errorf("verify-user: %s", verify.Body)
	}

	approve := ts.Do(t, "PUT", "/api/admin/approve-user", map[string]any{"user_id": userID}, testutil.WithCookies(ts.AdminCookies(t, "test123")...))
	if approve.Status != 200 {
		t.Fatalf("approve: %d %s", approve.Status, approve.Body)
	}
	if res := start(); res.Status != 200 || !strings.Contains(res.Text(), "Secret1?") {
		t.Errorf("question-start after the approval: %d %s", res.Status, res.Body)
	}
	if res := answer(); res.Status != 200 {
		t.Errorf("submit-answer after the approval: %d %s", res.Status, res.Body)
	}
}
