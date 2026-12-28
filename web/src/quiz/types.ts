import type { ClientQuestion } from '../shared/boot';

// The classes an option gets when the right answers are shown.
export type FeedbackClass = 'feedback-correct' | 'feedback-incorrect' | 'feedback-missed';

// Whether the answer counts as right, said in words next to "Continue" (new in 2.0).
export type Verdict = 'correct' | 'incorrect';

// The countdown of a question with a per-question time limit.
export interface QuestionTimer {
  text: string; // "M:SS"
  warning: boolean; // 10 seconds or less are left
  pending: boolean; // no time from the server yet: the timer is not shown
}

// The question on the screen. Every new drawing of a question gets a new key,
// so its elements (and the fade-in animation) start fresh.
export interface QuestionView {
  key: number;
  question: ClientQuestion;
  // Image path -> address of the unlocked picture, null while it is on its way. A path that is
  // not here loads in the usual way.
  pictures: Record<string, string | null>;
  picturesPercent: number; // how much of the pictures is here, 0-100
  animation: '' | 'question-fade-in' | 'question-fade-out';
  selected: number[]; // selected option indexes
  feedback: Record<number, FeedbackClass[]>; // option index -> feedback classes
  optionsDisabled: boolean; // answered, or the whole-quiz time ran out
  defaultText: string; // the starting text of the answer box
  textDisabled: boolean;
  textFeedback: '' | 'feedback-correct' | 'feedback-incorrect';
  checkerError: string | null; // shown under a wrong text answer
  correctValue: string | null; // shown under a wrong text answer
  timeUp: boolean; // shows "Time is up"
  // The teacher checks this answer by hand (manual_check): "the teacher will check it"
  pendingReview: boolean;
  timer: QuestionTimer;
}

// A result row of the results screen, as the server sends it (verify-user's final_results).
export interface ServerTestResult {
  question?: unknown;
  image?: unknown;
  file?: unknown;
  selected_answer?: unknown;
  correct_answer?: unknown; // left out while the right answers are hidden
  is_correct?: boolean | null; // left out while the right answers are hidden; null while the teacher checks it
  time_taken?: number;
  points?: number;
  earned_points?: number;
  checker_error?: string;
  timed_out?: boolean;
  pending_review?: boolean; // the teacher has not checked this answer yet (manual_check)
}

export interface FinalResults {
  test_results: ServerTestResult[];
  correct_count: number;
  total_count: number;
  percentage: number;
  earned_points?: number;
  total_points?: number;
  points_percentage?: number;
  total_time?: number;
  pending_count?: number; // answers the teacher has not checked yet
  all_completed?: boolean;
  show_answers_on_completion?: boolean;
}

// A result row kept by the page itself. It is shown only when the server's
// results cannot be fetched.
export interface ClientTestResult {
  questionId: number;
  question: unknown;
  image: unknown;
  file: unknown;
  selectedAnswer: string;
  isCorrect: boolean | null; // null while the right answers are hidden
  timeTaken: number;
  isMultipleChoice: boolean;
  isTextQuestion: boolean;
  checkerError: unknown;
  correctValue: unknown;
  timedOut: boolean;
  pendingReview: boolean; // the teacher checks it by hand
}

// sawPendingReview: some answer waited for the teacher while this screen was open,
// so "the teacher has checked all your answers" can be said once they are done.
export type ResultsContent =
  | { kind: 'server'; final: FinalResults; sawPendingReview: boolean }
  | { kind: 'client'; results: ClientTestResult[] };

export interface MessageView {
  text: string;
  success: boolean; // green "data updated" message instead of an error
}

export interface ViewState {
  loading: boolean;
  registration: {
    visible: boolean;
    username: string;
    fields: Record<string, string>; // field name -> value
    error: string | null;
    busy: boolean; // the request is on its way: the button is disabled
  };
  waiting: {
    visible: boolean;
    username: string;
    fields: Record<string, string>;
    message: MessageView | null;
  };
  username: string | null; // shown at the top once the student is known
  test: {
    visible: boolean;
    quizTimer: { visible: boolean; text: string; warning: boolean };
    progress: { percent: number; text: string };
    error: string | null;
    containerHidden: boolean; // the explanation step covers the question
    // The next question takes a while to come: this is shown in place of the old one.
    // picturesPercent: the question waits for its pictures; null: for the server's reply.
    opening: { picturesPercent: number | null; canSkip: boolean } | null;
    question: QuestionView | null;
    submit: { hidden: boolean; disabled: boolean };
    continueButton: { hidden: boolean; disabled: boolean };
    // Shown next to "Continue" after an answer, only while right answers are shown;
    // null for a timeout and on any other screen
    verdict: Verdict | null;
    explanation: { visible: boolean; question: string; html: string; nextDisabled: boolean };
  };
  results: { visible: boolean; content: ResultsContent | null };
}
