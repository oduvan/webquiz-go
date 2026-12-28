import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientQuestion, QuizBoot, Translations } from '../shared/boot';
import { OPENING_NOTICE_MS, QuizController, SKIP_PICTURES_AFTER_MS } from './controller';
import { chacha20 } from './pictures';

// Texts: a few real ones, every other key shows as "[key]".
const T = new Proxy(
  {
    question_n_of_m: 'Question {n} of {m}',
    please_fill_field: 'Fill "{field}"',
    submit_error: 'Error submitting answer: ',
  } as Record<string, string>,
  { get: (texts, key) => (String(key) in texts ? texts[String(key)] : '[' + String(key) + ']') },
) as Translations;

function choice(id: number, extra: Partial<ClientQuestion> = {}): ClientQuestion {
  return { id, points: 1, time_limit: 0, question: 'Q' + id + '?', options: ['A', 'B', 'C'], is_multiple_choice: false, ...extra } as ClientQuestion;
}

// The questions of the running quiz. The page does not get them with its boot data:
// the fake server gives them one by one, like the real one.
let quizQuestions: ClientQuestion[] = [];

function makeBoot({ questions, ...overrides }: Partial<QuizBoot> & { questions?: ClientQuestion[] } = {}): QuizBoot {
  quizQuestions = questions || [choice(1), choice(2, { is_multiple_choice: true, min_correct: 2 })];
  return {
    state: 'quiz',
    language: 'en',
    translations: T,
    version: 'test',
    title: 'Quiz',
    pictures: [],
    username_label: 'Name',
    registration_fields: [{ label: 'Group', name: 'group' }],
    show_right_answer: true,
    show_final_list: true,
    quiz_time_limit: 0,
    ...overrides,
  };
}

type Reply = { status?: number; json?: unknown; text?: string; bytes?: Uint8Array<ArrayBuffer> };
type Handler = (body: Record<string, unknown> | undefined, url: string) => Reply | Promise<Reply>;

// What the server adds to a good reply: the ids of the questions for a known student,
// and the question that is asked for.
function withQuestions(url: string, body: Record<string, unknown> | undefined, reply: Reply): Reply {
  const json = reply.json as Record<string, unknown> | undefined;
  if (reply.status || !json) return reply;
  if (url === 'api/question-start') {
    return { json: { question: quizQuestions.find((question) => question.id === body!.question_id), ...json } };
  }
  if (json.user_id && json.approved) {
    return { json: { question_ids: json.question_order || quizQuestions.map((question) => question.id), ...json } };
  }
  return reply;
}

// A fake server: the first route whose prefix starts the URL answers.
function fakeServer(routes: Record<string, Handler>) {
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> | undefined }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method: init.method || 'GET', body });
      for (const prefix of Object.keys(routes)) {
        if (url.indexOf(prefix) === 0) {
          const reply = withQuestions(url, body, await routes[prefix](body, url));
          const text = reply.text !== undefined ? reply.text : JSON.stringify(reply.json === undefined ? {} : reply.json);
          return new Response(reply.bytes || text, { status: reply.status || 200 });
        }
      }
      return new Response('{"error": "not found"}', { status: 404 });
    }),
  );
  return calls;
}

const flush = () => vi.advanceTimersByTimeAsync(0);

const REGISTERED = { user_id: '123456', username: 'Anna', approved: true, requires_approval: false };

function clearCookie() {
  document.cookie = 'user_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', vi.fn());
  clearCookie();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearCookie();
});

// Starts the page and registers Anna of group 10-A.
async function registered(boot: QuizBoot, routes: Record<string, Handler>) {
  const calls = fakeServer({ 'api/register': () => ({ json: REGISTERED }), 'api/question-start': () => ({ json: {} }), ...routes });
  const controller = new QuizController(boot);
  controller.start();
  await flush();
  controller.setRegistrationUsername('Anna');
  controller.setRegistrationField('group', '10-A');
  await controller.registerUser();
  await flush();
  return { controller, calls, state: () => controller.getSnapshot() };
}

describe('registration', () => {
  it('shows the form, filled with the values of last time', async () => {
    localStorage.setItem('webquiz_registration_data', JSON.stringify({ username: 'Anna', group: '10-A' }));
    fakeServer({});
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    const state = controller.getSnapshot();
    expect(state.loading).toBe(false);
    expect(state.registration.visible).toBe(true);
    expect(state.registration.username).toBe('Anna');
    expect(state.registration.fields.group).toBe('10-A');
  });

  it('registers with a token, shows the first question and starts its clock', async () => {
    const { calls, state } = await registered(makeBoot(), {});
    const register = calls.find((call) => call.url === 'api/register')!;
    expect(register.body).toMatchObject({ username: 'Anna', group: '10-A' });
    expect(String(register.body!.registration_token)).toMatch(/^[0-9a-f]{32}$/);
    expect(document.cookie).toContain('user_id=123456');
    expect(state().registration.visible).toBe(false);
    expect(state().test.visible).toBe(true);
    expect(state().test.question!.question.id).toBe(1);
    expect(state().test.progress.text).toBe('Question 1 of 2');
    expect(state().username).toBe('Anna');
    expect(calls.find((call) => call.url === 'api/question-start')!.body).toEqual({ user_id: '123456', question_id: 1 });
    expect(JSON.parse(localStorage.getItem('webquiz_registration_data')!)).toEqual({ username: 'Anna', group: '10-A' });
  });

  it('asks for the name and every field; errors go away after 5 seconds', async () => {
    const calls = fakeServer({});
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    await controller.registerUser();
    expect(controller.getSnapshot().registration.error).toBe('[please_enter_username]');
    controller.setRegistrationUsername('Anna');
    await controller.registerUser();
    expect(controller.getSnapshot().registration.error).toBe('Fill "Group"');
    await vi.advanceTimersByTimeAsync(5000);
    expect(controller.getSnapshot().registration.error).toBeNull();
    expect(calls.filter((call) => call.url === 'api/register')).toHaveLength(0);
  });

  it('shows the server error', async () => {
    fakeServer({ 'api/register': () => ({ status: 400, json: { error: 'Username already exists' } }) });
    const controller = new QuizController(makeBoot({ registration_fields: [] }));
    controller.start();
    await flush();
    controller.setRegistrationUsername('Anna');
    await controller.registerUser();
    expect(controller.getSnapshot().registration.error).toBe('Username already exists');
    expect(controller.getSnapshot().registration.busy).toBe(false);
  });
});

describe('answers', () => {
  it('a single choice: select, deselect, send, then feedback and Continue', async () => {
    const { controller, calls, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ json: { is_correct: false, correct_answer: 0, time_taken: 1.5, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    expect(state().test.submit.disabled).toBe(false);
    controller.selectCurrentAnswer(0);
    expect(state().test.question!.selected).toEqual([]);
    expect(state().test.submit.disabled).toBe(true);
    controller.selectCurrentAnswer(1);
    controller.submitClicked();
    expect(state().test.submit.disabled).toBe(true);
    await flush();

    expect(calls.find((call) => call.url === 'api/submit-answer')!.body).toEqual({ user_id: '123456', question_id: 1, selected_answer: 1 });
    const view = state().test.question!;
    expect(view.feedback).toEqual({ 1: ['feedback-incorrect'], 0: ['feedback-correct'] });
    expect(view.optionsDisabled).toBe(true);
    expect(state().test.submit.hidden).toBe(true);
    expect(state().test.continueButton).toEqual({ hidden: false, disabled: false });

    controller.continueClicked();
    expect(state().test.continueButton.disabled).toBe(true);
    expect(state().test.question!.animation).toBe('question-fade-out');
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.question!.animation).toBe('question-fade-in');
    expect(calls.filter((call) => call.url === 'api/question-start').map((call) => call.body!.question_id)).toEqual([1, 2]);
  });

  it('a multiple choice answer is sent sorted; missed right options are shown', async () => {
    const boot = makeBoot({ questions: [choice(1, { is_multiple_choice: true, min_correct: 2 })] });
    const { controller, calls, state } = await registered(boot, {
      'api/submit-answer': () => ({ json: { is_correct: false, correct_answer: [0, 1], test_completed: true } }),
    });
    controller.selectCurrentAnswer(2);
    controller.selectCurrentAnswer(0);
    expect(state().test.question!.selected).toEqual([2, 0]);
    controller.submitClicked();
    await flush();
    expect(calls.find((call) => call.url === 'api/submit-answer')!.body!.selected_answer).toEqual([0, 2]);
    expect(state().test.question!.feedback).toEqual({ 2: ['feedback-incorrect'], 0: ['feedback-correct'], 1: ['feedback-missed'] });
  });

  it('the answer cannot change while it is being sent', async () => {
    let answer: (reply: Reply) => void = () => undefined;
    const { controller, state } = await registered(makeBoot(), {
      'api/submit-answer': () => new Promise<Reply>((resolve) => (answer = resolve)),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    controller.selectCurrentAnswer(1);
    expect(state().test.question!.selected).toEqual([0]);
    controller.submitClicked(); // a second click does nothing
    answer({ json: { is_correct: true, correct_answer: 0, test_completed: false } });
    await flush();
    expect(state().test.question!.feedback).toEqual({ 0: ['feedback-correct'] });
  });

  it('a refused answer shows the error and can be sent again', async () => {
    const { controller, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ status: 409, json: { error: 'Already answered' } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.error).toBe('Error submitting answer: Already answered');
    expect(state().test.submit.disabled).toBe(false);
    expect(state().test.question!.optionsDisabled).toBe(false);
  });

  it('without right answers the next question comes by itself after 100 ms', async () => {
    const { controller, state } = await registered(makeBoot({ show_right_answer: false }), {
      'api/submit-answer': () => ({ json: { time_taken: 1, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.question!.optionsDisabled).toBe(true);
    expect(state().test.question!.feedback).toEqual({});
    expect(state().test.submit.hidden).toBe(true);
    expect(state().test.continueButton.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(99);
    expect(state().test.question!.question.id).toBe(1);
    await vi.advanceTimersByTimeAsync(1 + 450);
    expect(state().test.question!.question.id).toBe(2);
  });

  it('a text answer: the starting text enables submit; a wrong answer shows the checker message', async () => {
    const text = { id: 1, points: 1, time_limit: 0, question: 'Type', type: 'text', default_value: '41' } as ClientQuestion;
    const { controller, calls, state } = await registered(makeBoot({ questions: [text] }), {
      'api/submit-answer': () => ({ json: { is_correct: false, is_text_question: true, correct_value: '42', checker_error: 'Not 42', test_completed: true } }),
    });
    expect(state().test.question!.defaultText).toBe('41');
    expect(state().test.submit.disabled).toBe(false);
    controller.setTextAnswer('  ');
    expect(state().test.submit.disabled).toBe(true);
    controller.setTextAnswer('40');
    controller.submitClicked();
    expect(state().test.question!.textDisabled).toBe(true);
    await flush();
    expect(calls.find((call) => call.url === 'api/submit-answer')!.body!.selected_answer).toBe('40');
    const view = state().test.question!;
    expect(view.textFeedback).toBe('feedback-incorrect');
    expect(view.checkerError).toBe('Not 42');
    expect(view.correctValue).toBe('42');
  });

  it('the last answer shows the results from the server', async () => {
    const final = { test_results: [], correct_count: 2, total_count: 2, percentage: 100 };
    const { controller, state } = await registered(makeBoot({ questions: [choice(1)] }), {
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, test_completed: true } }),
      'api/verify-user/': () => ({ json: { valid: true, test_completed: true, final_results: final } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test.visible).toBe(false);
    expect(state().results.visible).toBe(true);
    expect(state().results.content).toEqual({ kind: 'server', final, sawPendingReview: false });
  });

  it("the page's own results are shown when the server's cannot be read", async () => {
    const { controller, state } = await registered(makeBoot({ questions: [choice(1)] }), {
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, time_taken: 2, test_completed: true } }),
      'api/verify-user/': () => ({ status: 500, text: 'oops' }),
    });
    controller.selectCurrentAnswer(1);
    controller.submitClicked();
    await flush();
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    const content = state().results.content!;
    expect(content.kind).toBe('client');
    expect(content.kind === 'client' && content.results[0]).toMatchObject({ questionId: 1, selectedAnswer: 'B', isCorrect: true, timeTaken: 2 });
  });
});

describe('explanations', () => {
  it('come after Continue; Next moves on once, even when pressed twice', async () => {
    const boot = makeBoot({ questions: [choice(1), choice(2), choice(3)] });
    const { controller, state } = await registered(boot, {
      'api/submit-answer': (body) =>
        ({ json: body!.question_id === 1 ? { is_correct: true, correct_answer: 0, explanation_html: '<p>Because</p>', test_completed: false } : { is_correct: true, correct_answer: 0, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    controller.continueClicked();
    const explanation = state().test.explanation;
    expect(explanation).toEqual({ visible: true, question: 'Q1?', html: '<p>Because</p>', nextDisabled: false });
    expect(state().test.containerHidden).toBe(true);
    expect(state().test.continueButton.hidden).toBe(true);

    void controller.nextAfterExplanation();
    void controller.nextAfterExplanation();
    expect(state().test.explanation.nextDisabled).toBe(true);
    await vi.advanceTimersByTimeAsync(399);
    expect(state().test.question!.question.id).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.explanation.visible).toBe(false);
    expect(state().test.containerHidden).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(state().test.question!.question.id).toBe(2);
  });
});

// The words "✓ Correct" or "✗ Incorrect" next to Continue (new in 2.0).
describe('the verdict next to Continue', () => {
  it('says "correct" for a right answer and is gone on the next question', async () => {
    const { controller, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, test_completed: false } }),
    });
    expect(state().test.verdict).toBeNull();
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.verdict).toBe('correct');
    expect(state().test.continueButton).toEqual({ hidden: false, disabled: false });

    controller.continueClicked();
    // The answered question fades out with its verdict
    expect(state().test.verdict).toBe('correct');
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.verdict).toBeNull();
  });

  it('says "incorrect" for a wrong answer', async () => {
    const { controller, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ json: { is_correct: false, correct_answer: 0, test_completed: false } }),
    });
    controller.selectCurrentAnswer(1);
    controller.submitClicked();
    await flush();
    expect(state().test.verdict).toBe('incorrect');
  });

  it('says "incorrect" for a partly right several-answers answer, though the picked option is right', async () => {
    const boot = makeBoot({ questions: [choice(1, { is_multiple_choice: true })] });
    const { controller, state } = await registered(boot, {
      'api/submit-answer': () => ({ json: { is_correct: false, correct_answer: [0, 1], test_completed: true } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.question!.feedback).toEqual({ 0: ['feedback-correct'], 1: ['feedback-missed'] });
    expect(state().test.verdict).toBe('incorrect');
  });

  it('follows is_correct for typed answers', async () => {
    const text = (id: number) => ({ id, points: 1, time_limit: 0, question: 'Type ' + id, type: 'text', default_value: '' }) as ClientQuestion;
    const { controller, state } = await registered(makeBoot({ questions: [text(1), text(2)] }), {
      'api/submit-answer': (body) =>
        ({ json: { is_correct: body!.selected_answer === '42', is_text_question: true, correct_value: '42', test_completed: body!.question_id === 2 } }),
    });
    controller.setTextAnswer('42');
    controller.submitClicked();
    await flush();
    expect(state().test.question!.textFeedback).toBe('feedback-correct');
    expect(state().test.verdict).toBe('correct');

    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.verdict).toBeNull();
    controller.setTextAnswer('24');
    controller.submitClicked();
    await flush();
    expect(state().test.question!.correctValue).toBe('42');
    expect(state().test.verdict).toBe('incorrect');
  });

  it('is not shown while right answers are hidden', async () => {
    const { controller, state } = await registered(makeBoot({ show_right_answer: false }), {
      'api/submit-answer': () => ({ json: { time_taken: 1, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.verdict).toBeNull();
    await vi.advanceTimersByTimeAsync(100 + 450);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.verdict).toBeNull();
  });

  it('is not shown when the countdown runs out: the question says "Time is up"', async () => {
    const boot = makeBoot({ questions: [choice(1, { time_limit: 2 }), choice(2)] });
    const { state } = await registered(boot, {
      'api/question-start': (body) => ({ json: body!.question_id === 1 ? { remaining_seconds: 2 } : {} }),
      'api/submit-answer': () => ({ json: { timed_out: true, is_correct: false, correct_answer: 0, test_completed: false } }),
    });
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(state().test.question!.timeUp).toBe(true);
    expect(state().test.continueButton.hidden).toBe(false);
    expect(state().test.verdict).toBeNull();
  });

  it("is not shown for the page's own time-up, even when the reply does not say timed_out", async () => {
    const boot = makeBoot({ questions: [choice(1, { time_limit: 2 }), choice(2)] });
    const { calls, state } = await registered(boot, {
      'api/question-start': (body) => ({ json: body!.question_id === 1 ? { remaining_seconds: 2 } : {} }),
      'api/submit-answer': () => ({ json: { is_correct: false, correct_answer: 0, test_completed: false } }),
    });
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(calls.find((call) => call.url === 'api/submit-answer')!.body!.selected_answer).toBeNull();
    expect(state().test.continueButton.hidden).toBe(false);
    expect(state().test.verdict).toBeNull();
  });

  it('is not shown when a sent answer comes back timed out', async () => {
    const { controller, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ json: { timed_out: true, is_correct: false, correct_answer: 0, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.question!.timeUp).toBe(true);
    expect(state().test.continueButton.hidden).toBe(false);
    expect(state().test.verdict).toBeNull();
  });

  it('is not shown when the whole-quiz time closes the quiz', async () => {
    const final = { test_results: [], correct_count: 0, total_count: 2, percentage: 0 };
    const { controller, state } = await registered(makeBoot({ quiz_time_limit: 10 }), {
      'api/submit-answer': () => ({ json: { timed_out: true, is_correct: false, correct_answer: 0, test_completed: true } }),
      'api/verify-user/': () => ({ json: { valid: true, test_completed: true, final_results: final } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().results.visible).toBe(true);
    expect(state().test.verdict).toBeNull();
  });

  it('is gone when the results are shown', async () => {
    const final = { test_results: [], correct_count: 1, total_count: 1, percentage: 100 };
    const { controller, state } = await registered(makeBoot({ questions: [choice(1)] }), {
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, test_completed: true } }),
      'api/verify-user/': () => ({ json: { valid: true, test_completed: true, final_results: final } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.verdict).toBe('correct');
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(state().results.visible).toBe(true);
    expect(state().test.verdict).toBeNull();
  });

  it('is hidden on the explanation step and stays hidden on the next question', async () => {
    const { controller, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, explanation_html: '<p>Because</p>', test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.verdict).toBe('correct');
    controller.continueClicked();
    expect(state().test.explanation.visible).toBe(true);
    expect(state().test.verdict).toBeNull();
    void controller.nextAfterExplanation();
    await vi.advanceTimersByTimeAsync(400);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.verdict).toBeNull();
  });

  it('a retried answer shows the verdict of the stored result', async () => {
    let attempts = 0;
    const { controller, calls, state } = await registered(makeBoot(), {
      'api/submit-answer': () => {
        attempts++;
        if (attempts === 1) throw new TypeError('Failed to fetch'); // the reply is lost on the way
        return { json: { is_correct: false, correct_answer: 0, test_completed: false } };
      },
    });
    controller.selectCurrentAnswer(1);
    controller.submitClicked();
    await flush();
    expect(state().test.verdict).toBeNull(); // the page waits for the connection
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls.filter((call) => call.url === 'api/submit-answer')).toHaveLength(2);
    expect(state().test.verdict).toBe('incorrect');
  });

  it('is not shown after a reload', async () => {
    document.cookie = 'user_id=123456;path=/';
    fakeServer({
      'api/verify-user/123456': () => ({ json: { valid: true, user_id: '123456', username: 'Anna', approved: true, next_question_index: 1, test_completed: false } }),
      'api/question-start': () => ({ json: {} }),
    });
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    expect(controller.getSnapshot().test.question!.question.id).toBe(2);
    expect(controller.getSnapshot().test.verdict).toBeNull();
  });
});

describe('time limits', () => {
  it('a question countdown sends an empty answer at zero', async () => {
    const boot = makeBoot({ questions: [choice(1, { time_limit: 5 }), choice(2)] });
    const { calls, state } = await registered(boot, {
      'api/question-start': () => ({ json: { remaining_seconds: 5 } }),
      'api/submit-answer': () => ({ json: { timed_out: true, is_correct: false, correct_answer: 0, test_completed: false } }),
    });
    expect(state().test.question!.timer).toEqual({ text: '0:05', warning: true, pending: false });
    await vi.advanceTimersByTimeAsync(4000);
    expect(state().test.question!.timer.text).toBe('0:01');
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(calls.find((call) => call.url === 'api/submit-answer')!.body).toEqual({ user_id: '123456', question_id: 1, selected_answer: null });
    const view = state().test.question!;
    expect(view.timeUp).toBe(true);
    expect(view.timer.text).toBe('0:00');
    expect(view.feedback).toEqual({ 0: ['feedback-correct'] });
    expect(state().test.continueButton.hidden).toBe(false);
  });

  it('countdown ticks redraw the page only when the shown time changes', async () => {
    const boot = makeBoot({ quiz_time_limit: 60, questions: [choice(1, { time_limit: 30 }), choice(2)] });
    const { controller, state } = await registered(boot, {
      'api/question-start': () => ({ json: { remaining_seconds: 30, quiz_remaining_seconds: 60 } }),
    });
    expect(state().test.question!.timer.text).toBe('0:30');
    expect(state().test.quizTimer.text).toBe('1:00');
    let updates = 0;
    const unsubscribe = controller.subscribe(() => updates++);
    // Both clocks tick every 250 ms, but the shown seconds stay the same for 3 ticks
    await vi.advanceTimersByTimeAsync(750);
    expect(updates).toBe(0);
    await vi.advanceTimersByTimeAsync(250);
    expect(state().test.question!.timer.text).toBe('0:29');
    expect(state().test.quizTimer.text).toBe('0:59');
    expect(updates).toBe(2); // one per clock
    unsubscribe();
  });

  it('a timed-out answer without right answers moves on after 1.5 seconds', async () => {
    const boot = makeBoot({ show_right_answer: false, questions: [choice(1, { time_limit: 2 }), choice(2)] });
    const { state } = await registered(boot, {
      'api/question-start': (body) => ({ json: body!.question_id === 1 ? { remaining_seconds: 2 } : {} }),
      'api/submit-answer': () => ({ json: { timed_out: true, test_completed: false } }),
    });
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(state().test.question!.timeUp).toBe(true);
    await vi.advanceTimersByTimeAsync(1499);
    expect(state().test.question!.question.id).toBe(1);
    await vi.advanceTimersByTimeAsync(1 + 450);
    expect(state().test.question!.question.id).toBe(2);
  });

  it('the whole-quiz countdown closes the quiz at zero', async () => {
    const final = { test_results: [], correct_count: 0, total_count: 2, percentage: 0 };
    const { calls, state } = await registered(makeBoot({ quiz_time_limit: 10 }), {
      'api/question-start': () => ({ json: { quiz_remaining_seconds: 10 } }),
      'api/submit-answer': () => ({ json: { timed_out: true, test_completed: true } }),
      'api/verify-user/': () => ({ json: { valid: true, test_completed: true, final_results: final } }),
    });
    expect(state().test.quizTimer).toEqual({ visible: true, text: '0:10', warning: true });
    await vi.advanceTimersByTimeAsync(10000);
    await flush();
    expect(calls.filter((call) => call.url === 'api/submit-answer').map((call) => call.body)).toEqual([
      { user_id: '123456', question_id: 1, selected_answer: null },
    ]);
    expect(state().results.visible).toBe(true);
    expect(state().test.quizTimer.visible).toBe(false);
  });

  it('whole-quiz time up on the "Continue" screen answers the next question', async () => {
    const final = { test_results: [], correct_count: 1, total_count: 2, percentage: 50 };
    const { controller, calls, state } = await registered(makeBoot({ quiz_time_limit: 10 }), {
      'api/question-start': () => ({ json: { quiz_remaining_seconds: 10 } }),
      'api/submit-answer': (body) => ({ json: body!.selected_answer === null ? { timed_out: true, test_completed: true } : { is_correct: true, correct_answer: 0, test_completed: false } }),
      'api/verify-user/': () => ({ json: { valid: true, test_completed: true, final_results: final } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.continueButton.hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(10000);
    await flush();
    const answers = calls.filter((call) => call.url === 'api/submit-answer').map((call) => call.body);
    expect(answers[1]).toEqual({ user_id: '123456', question_id: 2, selected_answer: null });
    expect(state().results.visible).toBe(true);
  });
});

describe('a stored student', () => {
  it('continues at the next question after a reload', async () => {
    document.cookie = 'user_id=123456;path=/';
    const calls = fakeServer({
      'api/verify-user/123456': () => ({ json: { valid: true, user_id: '123456', username: 'Anna', approved: true, next_question_index: 1, test_completed: false } }),
      'api/question-start': () => ({ json: {} }),
    });
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    const state = controller.getSnapshot();
    expect(state.loading).toBe(false);
    expect(state.registration.visible).toBe(false);
    expect(state.test.question!.question.id).toBe(2);
    expect(state.username).toBe('Anna');
    expect(calls.find((call) => call.url === 'api/question-start')!.body!.question_id).toBe(2);
  });

  it('follows the stored random question order', async () => {
    document.cookie = 'user_id=123456;path=/';
    fakeServer({
      'api/verify-user/123456': () => ({ json: { valid: true, user_id: '123456', username: 'Anna', approved: true, next_question_index: 0, test_completed: false, question_order: [2, 1] } }),
      'api/question-start': () => ({ json: {} }),
    });
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    expect(controller.getSnapshot().test.question!.question.id).toBe(2);
  });

  it('who waits for approval sees the waiting form, saves changes and checks', async () => {
    document.cookie = 'user_id=123456;path=/';
    let approved = false;
    const calls = fakeServer({
      'api/verify-user/123456': () => ({
        json: approved
          ? { valid: true, user_id: '123456', username: 'Anna K', approved: true, next_question_index: 0, test_completed: false }
          : { valid: true, user_id: '123456', username: 'Anna', approved: false, requires_approval: true, user_data: { username: 'Anna', group: '10-A' } },
      }),
      'api/update-registration': () => ({ json: { success: true } }),
      'api/question-start': () => ({ json: {} }),
    });
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    const state = () => controller.getSnapshot();
    expect(state().waiting).toMatchObject({ visible: true, username: 'Anna', fields: { group: '10-A' } });
    expect(state().loading).toBe(false);

    controller.setWaitingUsername('Anna K');
    await controller.updateRegistrationData();
    expect(calls.find((call) => call.url === 'api/update-registration')!.body).toEqual({ user_id: '123456', username: 'Anna K', group: '10-A' });
    expect(state().waiting.message).toEqual({ text: '[data_updated]', success: true });
    expect(state().username).toBe('Anna K');
    await vi.advanceTimersByTimeAsync(3000);
    expect(state().waiting.message).toBeNull();

    await controller.checkApprovalStatus();
    expect(state().waiting.message).toEqual({ text: '[not_approved_yet]', success: false });

    approved = true;
    await controller.checkApprovalStatus();
    await flush();
    expect(state().waiting.visible).toBe(false);
    expect(state().test.question!.question.id).toBe(1);
  });

  it('who finished sees the results', async () => {
    document.cookie = 'user_id=123456;path=/';
    const final = { test_results: [], correct_count: 1, total_count: 2, percentage: 50 };
    fakeServer({ 'api/verify-user/123456': () => ({ json: { valid: true, user_id: '123456', username: 'Anna', approved: true, test_completed: true, final_results: final } }) });
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    expect(controller.getSnapshot().results).toEqual({ visible: true, content: { kind: 'server', final, sawPendingReview: false } });
    expect(controller.getSnapshot().loading).toBe(false);
  });

  it('who is unknown gets the registration form', async () => {
    document.cookie = 'user_id=999999;path=/';
    fakeServer({ 'api/verify-user/': () => ({ json: { valid: false, message: 'User ID not found' } }) });
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    expect(controller.getSnapshot().registration.visible).toBe(true);
  });
});

describe('pictures', () => {
  const KEY = '01'.repeat(32);

  // A server with one locked picture, "p1"
  async function withPicture(picture: Handler) {
    const blobs: Blob[] = [];
    URL.createObjectURL = (blob) => 'blob:' + blobs.push(blob as Blob); // jsdom has none
    const boot = makeBoot({ pictures: ['p1'], questions: [choice(1, { image: '/imgs/q.svg', options: ['/imgs/q.svg', 'B'] })] });
    const result = await registered(boot, {
      'api/picture/': picture,
      'api/question-start': () => ({ json: { pictures: { '/imgs/q.svg': { id: 'p1', key: KEY } } } }),
    });
    return { ...result, blobs };
  }

  it('download before the registration and open with the question', async () => {
    const data = new TextEncoder().encode('<svg/>');
    chacha20(new Uint8Array(32).fill(1), data); // the same step locks and unlocks
    const { calls, state, blobs } = await withPicture(() => ({ bytes: data }));
    expect(calls.map((call) => call.url)).toEqual(['api/picture/p1', 'api/register', 'api/question-start']);
    expect(state().test.question!.pictures).toEqual({ '/imgs/q.svg': 'blob:1#/imgs/q.svg' });
    expect(blobs[0].type).toBe('image/svg+xml');
    expect(blobs[0].size).toBe(6);
  });

  it('a picture that the server does not have is loaded from its path', async () => {
    const { state } = await withPicture(() => ({ status: 404, text: '' }));
    expect(state().test.question!.question.id).toBe(1);
    expect(state().test.question!.pictures).toEqual({});
  });

  // A slow server: the picture of question 2 comes when the test calls send()
  async function withSlowPicture(boot: Partial<QuizBoot>, start: Record<string, unknown> = {}) {
    URL.createObjectURL = () => 'blob:1';
    let send = () => {};
    const result = await registered(makeBoot({ pictures: ['p1'], questions: [choice(1), choice(2, { image: '/imgs/q.png' })], ...boot }), {
      'api/register': () => ({ json: { ...REGISTERED, question_pictures: { 2: ['p1'] } } }),
      'api/picture/': () => new Promise((resolve) => (send = () => resolve({ bytes: new Uint8Array(3) }))),
      'api/question-start': (body) => ({
        json: { ...start, ...(body!.question_id === 2 ? { pictures: { '/imgs/q.png': { id: 'p1', key: KEY } } } : {}) },
      }),
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0 } }),
    });
    const starts = () => result.calls.filter((call) => call.url === 'api/question-start').length;
    // To the second question
    result.controller.selectCurrentAnswer(0);
    result.controller.submitClicked();
    await flush();
    result.controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450 + OPENING_NOTICE_MS);
    return { ...result, starts, send: () => send() };
  }

  it('a question waits for its pictures, and its clock starts after that', async () => {
    const { state, starts, send } = await withSlowPicture({});
    expect(starts()).toBe(1); // only question 1
    expect(state().test.opening).toEqual({ picturesPercent: 0, canSkip: false });
    expect(state().test.progress.text).toBe('Question 2 of 2');
    expect(state().test.continueButton.hidden).toBe(true);
    send();
    await flush();
    expect(starts()).toBe(2);
    expect(state().test.opening).toBeNull();
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.question!.pictures).toEqual({ '/imgs/q.png': 'blob:1#/imgs/q.png' });
  });

  it('a student who waits long may open the question without them', async () => {
    const { controller, state, starts, send } = await withSlowPicture({});
    await vi.advanceTimersByTimeAsync(SKIP_PICTURES_AFTER_MS);
    expect(state().test.opening).toEqual({ picturesPercent: 0, canSkip: true });
    controller.openWithoutPictures();
    await flush();
    expect(starts()).toBe(2);
    expect(state().test.question!.pictures).toEqual({ '/imgs/q.png': null }); // still on its way
    send();
    await flush();
    expect(state().test.question!.pictures).toEqual({ '/imgs/q.png': 'blob:1#/imgs/q.png' });
  });

  it('a question does not wait while the clock of the whole quiz runs', async () => {
    const { state, starts, send } = await withSlowPicture({ quiz_time_limit: 60 }, { quiz_remaining_seconds: 60 });
    expect(starts()).toBe(2);
    expect(state().test.opening).toBeNull();
    expect(state().test.question!.pictures).toEqual({ '/imgs/q.png': null });
    send();
    await flush();
    expect(state().test.question!.pictures).toEqual({ '/imgs/q.png': 'blob:1#/imgs/q.png' });
  });

  it('after a reload a question whose clock runs does not wait either', async () => {
    document.cookie = 'user_id=123456;path=/';
    const student = { valid: true, user_id: '123456', username: 'Anna', approved: true, next_question_index: 1, question_pictures: { 1: ['p0'], 2: ['p1'] } };
    for (const clockRunning of [false, true]) {
      const calls = fakeServer({
        'api/verify-user/': () => ({ json: { ...student, clock_running: clockRunning } }),
        'api/picture/': () => new Promise(() => {}),
        'api/question-start': () => ({ json: {} }),
      });
      new QuizController(makeBoot({ pictures: ['p0', 'p1'] })).start();
      await flush();
      expect(calls.some((call) => call.url === 'api/question-start')).toBe(clockRunning);
      // Pictures of answered questions are not needed any more
      expect(calls.filter((call) => call.url.indexOf('api/picture/') === 0).map((call) => call.url)).toEqual(['api/picture/p1']);
    }
  });
});

describe('questions come one by one', () => {
  it('the page asks for a question only when it opens', async () => {
    const { controller, calls, state } = await registered(makeBoot(), {
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, test_completed: false } }),
    });
    const asked = () => calls.filter((call) => call.url === 'api/question-start').map((call) => call.body!.question_id);
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    expect(state().test.continueButton.hidden).toBe(false);
    expect(asked()).toEqual([1]);
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(asked()).toEqual([1, 2]);
  });

  it('the form stays, with its button off, until the first question comes', async () => {
    let answer: (reply: Reply) => void = () => undefined;
    fakeServer({
      'api/register': () => ({ json: REGISTERED }),
      'api/question-start': () => new Promise<Reply>((resolve) => (answer = resolve)),
    });
    const controller = new QuizController(makeBoot({ registration_fields: [] }));
    controller.start();
    await flush();
    controller.setRegistrationUsername('Anna');
    void controller.registerUser();
    await flush();
    expect(controller.getSnapshot().registration).toMatchObject({ visible: true, busy: true });
    expect(controller.getSnapshot().test.visible).toBe(false);
    answer({ json: {} });
    await flush();
    expect(controller.getSnapshot().registration).toMatchObject({ visible: false, busy: false });
    expect(controller.getSnapshot().test).toMatchObject({ visible: true, question: { question: { id: 1 } } });
  });

  it('while the connection is down the answered question waits, then the next one opens', async () => {
    let online = true;
    const { controller, state } = await registered(makeBoot(), {
      'api/question-start': () => {
        if (!online) throw new TypeError('Failed to fetch');
        return { json: {} };
      },
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    online = false;
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(1000);
    expect(state().test.question!.question.id).toBe(1);
    expect(state().test.continueButton.disabled).toBe(true);
    online = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.progress.text).toBe('Question 2 of 2');
  });

  it('a refused question shows the reason, and Continue asks again', async () => {
    let refused = true;
    const { controller, state } = await registered(makeBoot(), {
      'api/question-start': (body) => (refused && body!.question_id === 2 ? { status: 404, json: { error: 'User not found' } } : { json: {} }),
      'api/submit-answer': () => ({ json: { is_correct: true, correct_answer: 0, test_completed: false } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test.error).toBe('User not found');
    expect(state().test.question).toMatchObject({ question: { id: 1 }, animation: '' });
    expect(state().test.continueButton).toEqual({ hidden: false, disabled: false });
    refused = false;
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test.question!.question.id).toBe(2);
    expect(state().test.error).toBeNull();
  });

  it('a refused first question shows the reason, and Continue asks again', async () => {
    let refused = true;
    const { controller, state } = await registered(makeBoot(), {
      'api/question-start': () => (refused ? { status: 500, text: 'oops' } : { json: {} }),
    });
    expect(state().registration.visible).toBe(false);
    expect(state().test).toMatchObject({ visible: true, question: null, error: '[status_check_error]', submit: { hidden: true } });
    refused = false;
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(450);
    expect(state().test).toMatchObject({ question: { question: { id: 1 } }, submit: { hidden: false }, continueButton: { hidden: true } });
  });

  it('a question that comes after the whole-quiz time is over is not shown', async () => {
    let answer: (reply: Reply) => void = () => undefined;
    const final = { test_results: [], correct_count: 1, total_count: 2, percentage: 50 };
    const { controller, calls, state } = await registered(makeBoot({ quiz_time_limit: 10 }), {
      'api/question-start': (body) =>
        body!.question_id === 1 ? { json: { quiz_remaining_seconds: 10 } } : new Promise<Reply>((resolve) => (answer = resolve)),
      'api/submit-answer': (body) => ({ json: body!.selected_answer === null ? { timed_out: true, test_completed: true } : { is_correct: true, correct_answer: 0, test_completed: false } }),
      'api/verify-user/': () => ({ json: { valid: true, test_completed: true, final_results: final } }),
    });
    controller.selectCurrentAnswer(0);
    controller.submitClicked();
    await flush();
    await vi.advanceTimersByTimeAsync(9000);
    controller.continueClicked();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[calls.length - 2].body).toEqual({ user_id: '123456', question_id: 2, selected_answer: null });
    expect(state().results.visible).toBe(true);
    answer({ json: {} });
    await flush();
    expect(state().test.visible).toBe(false);
    expect(state().results.visible).toBe(true);
  });
});

describe('manual check by the teacher', () => {
  const manual = { id: 1, points: 2, time_limit: 0, question: 'Why?', type: 'text', default_value: '' } as ClientQuestion;

  it('says the teacher will check the answer and shows Continue, without right or wrong', async () => {
    const { controller, state } = await registered(makeBoot({ questions: [manual, choice(2)] }), {
      'api/submit-answer': () => ({ json: { pending_review: true, is_text_question: true, test_completed: false, time_taken: 3 } }),
    });
    controller.setTextAnswer('Because');
    controller.submitClicked();
    await flush();
    const view = state().test.question!;
    expect(view.pendingReview).toBe(true);
    expect(view.textDisabled).toBe(true);
    expect(view.textFeedback).toBe('');
    expect(view.correctValue).toBeNull();
    expect(state().test.verdict).toBeNull();
    expect(state().test.submit.hidden).toBe(true);
    expect(state().test.continueButton).toEqual({ hidden: false, disabled: false });
  });

  it('moves on by itself when right answers are hidden', async () => {
    const { controller, state } = await registered(makeBoot({ show_right_answer: false, questions: [manual, choice(2)] }), {
      'api/submit-answer': () => ({ json: { pending_review: true, test_completed: false } }),
    });
    controller.setTextAnswer('Because');
    controller.submitClicked();
    await flush();
    expect(state().test.question!.pendingReview).toBe(true);
    expect(state().test.continueButton.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(1499);
    expect(state().test.question!.question.id).toBe(1);
    await vi.advanceTimersByTimeAsync(1 + 450);
    expect(state().test.question!.question.id).toBe(2);
  });

  it('the results screen asks again every 5 seconds until the teacher has checked everything', async () => {
    document.cookie = 'user_id=123456;path=/';
    const waiting = {
      test_results: [{ question: 'Why?', selected_answer: 'Because', is_correct: null, pending_review: true, points: 2, earned_points: 0 }],
      correct_count: 0,
      total_count: 1,
      percentage: 0,
      pending_count: 1,
    };
    const checked = {
      test_results: [{ question: 'Why?', selected_answer: 'Because', is_correct: true, points: 2, earned_points: 2 }],
      correct_count: 1,
      total_count: 1,
      percentage: 100,
      pending_count: 0,
    };
    let final: Record<string, unknown> = waiting;
    const calls = fakeServer({
      'api/verify-user/123456': () => ({ json: { valid: true, user_id: '123456', username: 'Anna', approved: true, test_completed: true, final_results: final } }),
    });
    const verifyCount = () => calls.filter((call) => call.url === 'api/verify-user/123456').length;
    const controller = new QuizController(makeBoot());
    controller.start();
    await flush();
    expect(controller.getSnapshot().results.content).toEqual({ kind: 'server', final: waiting, sawPendingReview: true });
    expect(verifyCount()).toBe(1);

    // Nothing new: the page asks again, the screen stays as it was
    const shown = controller.getSnapshot().results;
    await vi.advanceTimersByTimeAsync(5000);
    expect(verifyCount()).toBe(2);
    expect(controller.getSnapshot().results).toBe(shown);

    // The teacher decided: the new results are drawn and the page stops asking
    final = checked;
    await vi.advanceTimersByTimeAsync(5000);
    expect(verifyCount()).toBe(3);
    expect(controller.getSnapshot().results.content).toEqual({ kind: 'server', final: checked, sawPendingReview: true });
    await vi.advanceTimersByTimeAsync(20000);
    expect(verifyCount()).toBe(3);
  });

  it('results without waiting answers are not asked for again', async () => {
    document.cookie = 'user_id=123456;path=/';
    const final = { test_results: [], correct_count: 1, total_count: 1, percentage: 100, pending_count: 0 };
    const calls = fakeServer({
      'api/verify-user/123456': () => ({ json: { valid: true, user_id: '123456', username: 'Anna', approved: true, test_completed: true, final_results: final } }),
    });
    new QuizController(makeBoot()).start();
    await flush();
    await vi.advanceTimersByTimeAsync(20000);
    expect(calls.filter((call) => call.url.indexOf('api/verify-user/') === 0).length).toBe(1);
  });
});
