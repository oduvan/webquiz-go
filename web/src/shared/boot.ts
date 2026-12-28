const BOOT_MARKER = '__WEBQUIZ_BOOT__';

// Reads the JSON that the Go server puts into <script id="webquiz-boot">.
// In the Vite dev server the script still holds the raw marker, so the page's
// own dev fallback is returned instead.
export function readBoot<T>(devFallback: T): T {
  const el = document.getElementById('webquiz-boot');
  const text = el && el.textContent ? el.textContent.trim() : '';
  if (text === '' || text === BOOT_MARKER) {
    return devFallback;
  }
  return JSON.parse(text) as T;
}

// The boot data of each page. These types mirror the Go structs in
// internal/server/pages.go (QuizBoot, AdminBoot, FilesBoot, LiveStatsBoot,
// CSVTableBoot, ReviewBoot); change both together. Values marked "as written in the
// quiz file" come straight from YAML: show them with plain(), never as HTML.

export type Translations = Record<string, string>;

// A question on the quiz page, without its answers.
interface QuestionBase {
  id: number;
  points: number; // rounded to 2 decimals, whole numbers without a fraction
  time_limit: number; // effective seconds for this question, 0 = no limit
  question?: unknown; // the question text as written in the quiz file; only when set
  image?: unknown; // image path as written in the quiz file (for example "/imgs/a.png"); only when set
  file?: string; // attachment download path "/attach/<name>"; only when set
}

export interface ChoiceQuestion extends QuestionBase {
  type?: undefined;
  options: unknown[]; // as written in the quiz file; an option that starts with "/" is an image path
  is_multiple_choice: boolean;
  min_correct?: unknown; // only for multiple choice: how many right options are needed
}

export interface TextQuestion extends QuestionBase {
  type: 'text';
  default_value: unknown; // the starting text of the answer box, as written in the quiz file
}

export type ClientQuestion = ChoiceQuestion | TextQuestion;

export interface RegistrationField {
  label: string; // shown to the student
  name: string; // the key of the value in the registration request
}

// The quiz page (static_dir/index.html, served at "/").
export interface QuizBoot {
  // "quiz_selection_required": several quiz files and no default.yaml; the
  // page asks the admin to choose one in the admin panel.
  state: 'quiz' | 'quiz_selection_required';
  language: 'uk' | 'en';
  translations: Translations;
  version: string;
  title: string;
  pictures: string[]; // ids of all pictures of the quiz; they download early, locked
  username_label: string;
  registration_fields: RegistrationField[];
  show_right_answer: boolean;
  show_final_list: boolean;
  quiz_time_limit: number; // whole-quiz seconds, 0 = no limit
}

export interface NetworkURL {
  label: string; // "Network Access (<ip>)"
  quiz_url: string;
}

// The admin page (/admin/). It comes before the login, so it holds nothing
// private; the rest comes from the admin API and the socket.
export interface AdminBoot {
  is_trusted_ip: boolean; // log in without the master key
  network_info: { urls: NetworkURL[] };
  version: string;
  tunnel_public_key: string; // "" without a tunnel
  repo_url: string; // the project's repository (internal/version RepoURL): releases and the "new version" check
  pages_url: string; // the online documentation (internal/version PagesURL)
}

// The file manager (/files/). It comes before the login, so it only says which
// tabs there are; the config comes from GET /api/admin/config.
export interface FilesBoot {
  is_trusted_ip: boolean;
  config: boolean; // show the Config tab: the server has a config file
  wifi: boolean; // show the Wi-Fi tab: a Raspberry Pi with the ready-made image
}

// The live stats page (/live-stats/): after the login everything comes over
// its WebSocket.
export interface LiveStatsBoot {
  is_trusted_ip: boolean; // no master key needed
}

// The CSV table page (/files/csv/<name>): it reads the file name from its address.
export type CsvTableBoot = Record<string, never>;

// The review page (/review/), where teachers mark answers to manual_check
// questions right or wrong. The answers come over its WebSocket.
export interface ReviewBoot {
  is_trusted_ip: boolean; // no master key needed
  language: 'uk' | 'en';
  translations: Translations; // the review_* texts and the others
  version: string;
}
