import { readBoot, type QuizBoot, type Translations } from '../shared/boot';
import { mountPage } from '../shared/mount';
import { QuizController } from './controller';
import { QuizPage } from './QuizPage';
import './quiz.css';

// In the Vite dev server the page has no boot data: sample settings are used, and
// every text shows its translation key.
function devBoot(): QuizBoot {
  const keys = new Proxy({}, { get: (_target, key) => String(key) }) as Translations;
  return {
    state: 'quiz',
    language: 'en',
    translations: keys,
    version: 'dev',
    title: 'Sample quiz',
    pictures: [],
    username_label: 'username_label',
    registration_fields: [],
    show_right_answer: true,
    show_final_list: true,
    quiz_time_limit: 0,
  };
}

export function startQuizPage() {
  const boot = readBoot<QuizBoot>(devBoot());
  document.documentElement.lang = boot.language; // the page's language follows the config
  // The controller starts once, before React renders (StrictMode may render twice)
  const controller = boot.state === 'quiz' ? new QuizController(boot) : null;
  if (controller) controller.start();
  mountPage(<QuizPage boot={boot} controller={controller} />, {
    themeTitle: boot.translations.toggle_theme,
  });
}
