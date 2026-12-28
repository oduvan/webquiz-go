// Live stats show the names, the results and the right answers, so the page asks for
// the master key (new in the Go version: 1.19 showed them to the whole local network).
import { defaultQuiz, expect, hasHorizontalScroll, test } from '../../fixtures/quiz';

const QUIZ = defaultQuiz({ title: 'Test', questions: [{ question: 'Capital?', options: ['Kyiv', 'Lviv'], correct_answer: 0 }] });

test('a new device sees nothing until it enters the master key', async ({ page, request, launch }) => {
  await page.setViewportSize({ width: 375, height: 667 }); // a phone
  const server = await launch({ quizzes: QUIZ });
  await request.post(`${server.url}/api/register`, { data: { username: 'Anna' } });
  const sockets: string[] = [];
  page.on('websocket', (socket) => sockets.push(socket.url()));

  await page.goto(server.url + '/live-stats/');
  const key = page.locator('#master-key');
  await expect(key).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Anna');
  await expect(page.locator('.filter-bar')).toHaveCount(0);
  expect(await hasHorizontalScroll(page)).toBe(false);
  expect(sockets).toEqual([]);

  await key.fill('wrong');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.locator('#login-error')).toBeVisible();
  await expect(page.locator('.filter-bar')).toHaveCount(0);

  await key.fill('test123');
  await key.press('Enter');
  await expect(page.locator('.username-text')).toHaveText('Anna');
  await expect(key).toHaveCount(0);

  // The browser keeps the session
  await page.reload();
  await expect(page.locator('.username-text')).toHaveText('Anna');
});

test('a trusted address needs no key', async ({ page, launch }) => {
  const server = await launch({ quizzes: QUIZ, config: { admin: { trusted_ips: ['127.0.0.1'] } } });
  await page.goto(server.url + '/live-stats/');
  await expect(page.locator('#noDataMessage')).toBeVisible();
  await expect(page.locator('#master-key')).toHaveCount(0);
});
