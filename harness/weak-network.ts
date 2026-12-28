// The weak network scenarios: a long quiz with many pictures, small and big,
// and students whose browsers have a huge latency, a slow connection or breaks.
//
// The pictures weigh about 24 MB together. On 1 Mbit/s that takes more than three
// minutes, so many questions come before all pictures are here.

import type { NetworkSpec } from './network';
import type { PictureSpec, Shape } from './pngs';
import type { Agent, AnswerSpec, Dict, Outcome, Plan, Scenario } from './scenarios';

const COLORS: { word: Record<'m' | 'n', string>; rgb: [number, number, number] }[] = [
  { word: { m: 'червоний', n: 'червоне' }, rgb: [210, 40, 40] },
  { word: { m: 'синій', n: 'синє' }, rgb: [40, 80, 220] },
  { word: { m: 'зелений', n: 'зелене' }, rgb: [30, 150, 60] },
  { word: { m: 'чорний', n: 'чорне' }, rgb: [20, 20, 20] },
];
const SHAPES: { shape: Shape; word: string; gender: 'm' | 'n' }[] = [
  { shape: 'square', word: 'квадрат', gender: 'm' },
  { shape: 'circle', word: 'коло', gender: 'n' },
  { shape: 'triangle', word: 'трикутник', gender: 'm' },
];

/** Thing number i (0-11): its name in Ukrainian and how to draw it. */
function thing(i: number) {
  const { shape, word, gender } = SHAPES[i % 3];
  const color = COLORS[Math.floor(i / 3) % 4];
  return { name: `${color.word[gender]} ${word}`, spec: { shape, color: color.rgb } };
}

// Picture sizes: small under 1 KB, medium about 400 KB, big about 4 MB (a photo from a phone)
const WEIGHTS: Record<string, Partial<PictureSpec>> = {
  small: { size: 120 },
  medium: { size: 520, grain: true },
  big: { size: 1650, grain: true },
};

type Kind = 'small' | 'medium' | 'big' | 'options' | 'big-options' | 'text';
const KINDS: Kind[] = [
  'small', 'big', 'options', 'medium', 'text', 'medium', 'options', 'big',
  'small', 'medium', 'big-options', 'big', 'text', 'options', 'medium', 'small',
  'big', 'options', 'medium', 'text', 'big', 'medium', 'options', 'small',
];

function buildQuiz(): { questions: Dict[]; answers: Record<number, AnswerSpec>; images: Record<string, PictureSpec> } {
  const questions: Dict[] = [];
  const answers: Record<number, AnswerSpec> = {};
  const images: Record<string, PictureSpec> = {};
  let files = 0;
  // The file name says nothing about the picture: an agent has to look at it
  const addPicture = (index: number, weight: string): string => {
    files += 1;
    const name = `picture-${String(files).padStart(2, '0')}.png`;
    images[name] = { ...thing(index).spec, ...WEIGHTS[weight] };
    return `/imgs/${name}`;
  };
  KINDS.forEach((kind, position) => {
    const id = position + 1;
    const right = (position * 5) % 12;
    const things = [right, right + 1, right + 4, right + 6].map((i) => i % 12);
    const correct = position % 4;
    const order = [...things.slice(1, correct + 1), right, ...things.slice(correct + 1)];
    if (kind === 'text') {
      questions.push({
        question: `Питання ${id}. Скільки буде ${id} + 7? Введіть число.`,
        checker: `assert to_int(user_answer) == ${id + 7}, 'Ні'`,
        correct_value: String(id + 7),
      });
      answers[id] = { text: String(id + 7) };
    } else if (kind === 'options' || kind === 'big-options') {
      const options = order.map((i) => addPicture(i, kind === 'options' ? 'small' : 'medium'));
      questions.push({ question: `Питання ${id}. Де тут ${thing(right).name}?`, options, correct_answer: correct });
      answers[id] = options[correct];
    } else {
      questions.push({
        question: `Питання ${id}. Що намальовано?`,
        image: addPicture(right, kind),
        options: order.map((i) => thing(i).name),
        correct_answer: correct,
      });
      answers[id] = thing(right).name;
    }
  });
  return { questions, answers, images };
}

const FAR: NetworkSpec = { latency: 2000, down: 4000 }; // fast enough, but every request takes seconds
const SLOW: NetworkSpec = { latency: 500, down: 700 };
const AWFUL: NetworkSpec = { latency: 3000, down: 400 };
const BREAKS: NetworkSpec = { latency: 400, down: 2000, breaks: { every: 25, for: 8, drop: true } };

const { questions, answers, images } = buildQuiz();
const everyQuestion = questions.map((_, i) => i + 1);
const all = (outcome: Outcome) => Object.fromEntries(everyQuestion.map((id) => [id, outcome]));

/** Students that differ only in the network. They look at the pictures and then answer right after `think` seconds. */
function students(think: number): Record<string, Plan> {
  const actions: Plan['actions'] = Object.fromEntries(everyQuestion.map((n) => [n, ['answer', null, think]]));
  const plan = (network?: NetworkSpec, device: 'desktop' | 'phone' = 'desktop'): Plan => ({ actions, device, network, looks: true });
  return {
    'n01-good': plan(),
    'n02-far': plan(FAR),
    'n03-slow-phone': plan(SLOW, 'phone'),
    'n04-awful': plan(AWFUL),
    'n05-breaks-phone': plan(BREAKS, 'phone'),
    'n06-reloads': {
      ...plan(SLOW),
      actions: { ...actions, 3: ['reload', 1, null, think + 3], 9: ['reload', 1, null, think + 3], 15: ['reload', 1, null, think + 3] },
    },
  };
}

const SEE =
  'The questions are about pictures, so you have to look at the screen with your own eyes. After each command the tool ' +
  'prints a line `SCREENSHOT: <file>` (the whole page, also the part below the screen). Open exactly that file with the Read tool (this is the only file you may read), look ' +
  'at the picture and choose the answer that matches it. If a picture is not on the screenshot yet, run `wait 5` and look ' +
  'again. File names such as `picture-07.png` say nothing about the picture: never guess from them. The quiz is long (24 ' +
  'questions), so you may use up to 160 commands. Your network is weak: a page or a question can take a long time to come; ' +
  'then use `wait 5` a few times before you try anything else. In NOTES say what a student with this network would find ' +
  'annoying or confusing: long empty screens, missing pictures, unclear messages, lost answers, time that ran out.';

const AGENTS: Record<string, Agent> = {
  'agent-far': { device: 'desktop', network: FAR, persona: `You are a careful student. ${SEE}` },
  'agent-slow-phone': {
    device: 'phone',
    network: SLOW,
    persona:
      'You are a student with a phone. The first two times the button "Відкрити без зображень" appears, you press it ' +
      `at once; later you wait for the pictures. ${SEE}`,
  },
  'agent-awful': { device: 'desktop', network: AWFUL, persona: `You are a patient student. ${SEE}` },
  'agent-breaks-phone': {
    device: 'phone',
    network: BREAKS,
    persona: `You are a student with a phone. Your Wi-Fi disappears for a while again and again. ${SEE}`,
  },
  'agent-impatient': {
    device: 'desktop',
    network: SLOW,
    persona:
      'You are an impatient student. When a button seems to do nothing, you click it again at once. You do not like to ' +
      'wait: the first six times the screen says that pictures or a question are loading ("Завантаження..."), you run ' +
      '`reload` right away and do not use `wait` first. Twice in the quiz you also run `reload` in the middle of a question, ' +
      `after you clicked an option but before you send the answer. ${SEE}`,
  },
};

function weakNetwork(
  name: string,
  description: string,
  start_settings: Dict,
  extra: Partial<Scenario> & { think: number; expected?: Record<string, Record<number, Outcome>> },
): Scenario {
  const { think, expected, ...rest } = extra;
  const scripted = rest.scripted ?? students(think);
  return {
    name,
    description,
    quiz_file: 'pictures.yaml',
    files: { images },
    quiz: { title: 'Малюнки', show_right_answer: true, questions },
    start_settings,
    answers,
    scripted,
    expectations: expected ?? Object.fromEntries(Object.keys(scripted).map((student) => [student, all('correct')])),
    agents: {},
    agents_see: true,
    time_tolerance: 20, // requests wait in the queue behind pictures
    finish_after: 0,
    max_seconds: 1800,
    ...rest,
  };
}

const COMMON =
  '24 questions with 39 pictures (about 24 MB: small ones, 400 KB ones and 4 MB ones). Students: a good network, a round ' +
  'trip of 2 s, a slow phone, a round trip of 3 s with 400 kbit/s, a phone whose network breaks every 25 s, and one who reloads. ';

/** 25 students behind one access point. */
function classStudents(): Record<string, Plan> {
  const network: NetworkSpec = { latency: 150, down: 20_000 };
  return Object.fromEntries(
    Array.from({ length: 25 }, (_, i): [string, Plan] => {
      const actions: Plan['actions'] = Object.fromEntries(everyQuestion.map((n) => [n, ['answer', null, 2 + ((i + n) % 5)]]));
      return [`c${String(i + 1).padStart(2, '0')}`, { actions, device: i % 2 ? 'phone' : 'desktop', network, looks: true }];
    }),
  );
}

export const WEAK_NETWORK: Scenario[] = [
  weakNetwork(
    'weak-network',
    `${COMMON}120 s per question, right answers shown. The AI agents look at screenshots to answer.`,
    { time_limit: { per_question: 120 } },
    { think: 2, agents: AGENTS, max_seconds: 3600 },
  ),
  weakNetwork(
    'weak-network-short',
    `${COMMON}Only 20 s per question, random order, right answers hidden: the time must be enough for everybody.`,
    { time_limit: { per_question: 20 }, randomize_questions: true, show_right_answer: false },
    { think: 2 },
  ),
  weakNetwork(
    'weak-network-exam',
    `${COMMON}4 minutes for the whole quiz: students with the worst networks run out of time.`,
    { time_limit: { whole_quiz: 240 }, show_right_answer: false },
    { think: 1, expected: { 'n01-good': all('correct') } },
  ),
  weakNetwork(
    'weak-network-class',
    'The same quiz (about 24 MB of pictures) for 25 students behind one access point with 20 Mbit/s for the whole class. ' +
      '30 s per question, random order.',
    { time_limit: { per_question: 30 }, randomize_questions: true },
    { think: 2, scripted: classStudents(), access_point: 20_000 },
  ),
];
