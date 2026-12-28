// The Wi-Fi tab of the file manager, which only a Raspberry Pi with the
// ready-made image has: its start script sets WEBQUIZ_WIFI_CONF.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import path from 'node:path';
import { expect, test } from '../../fixtures/helpers';
import { hasHorizontalScroll } from '../../fixtures/quiz';

const TRUSTED = { admin: { master_key: 'test123', trusted_ips: ['127.0.0.1'] } };

// The rows of the list: "name | network and address | badge"
function rows(page: Page): Promise<string[]> {
  return page.locator('#wifi-list .wifi-row').evaluateAll((all) =>
    all.map((row) => [row.querySelector('button')!, row.children[1], row.querySelector('.wifi-badge')].map((part) => part?.textContent ?? '').join(' | ')),
  );
}

function saveNetworks(dir: string, networks: Record<string, string>) {
  mkdirSync(path.join(dir, 'wifi'), { recursive: true });
  for (const [name, text] of Object.entries(networks)) writeFileSync(path.join(dir, 'wifi', name + '.conf'), text);
}

test.describe('Wi-Fi tab on a computer', () => {
  test.use({ serverOptions: { config: TRUSTED } });

  test('there is no Wi-Fi tab', async ({ page, server }) => {
    await page.goto(`${server.url}/files/`);
    await expect(page.locator('#config-tab-button')).toBeVisible();
    await expect(page.locator('.tab[data-tab="wifi"]')).toHaveCount(0);
  });
});

test.describe('Wi-Fi tab on a Raspberry Pi', () => {
  // The path is inside the server's folder, where the program works
  test.use({ serverOptions: { config: TRUSTED, env: { WEBQUIZ_WIFI_CONF: 'wifi.conf' } } });

  test('a new device: wrong values are explained, right ones are saved', async ({ page, server }) => {
    const file = path.join(server.dir, 'wifi.conf');
    await page.goto(`${server.url}/files/`);
    await page.locator('.tab[data-tab="wifi"]').click();
    await expect(page.locator('#wifi-ssid')).toHaveValue('');
    await expect(page.locator('#wifi-password')).toBeDisabled();

    await page.locator('#wifi-ssid').fill('School Wi-Fi');
    await page.locator('#wifi-password').fill('short');
    await page.locator('#wifi-fixed').check();
    await page.locator('#wifi-ip').fill('192.168.1.50');
    await page.locator('#wifi-gateway').fill('192.168.0.1');
    await page.locator('#wifi-save').click();
    const error = page.locator('#wifi-message-area .message.error');
    await expect(error).toContainText('from 8 to 63 characters');
    await expect(error).toContainText('in the same network');
    expect(existsSync(file)).toBe(false);

    // The form keeps what was typed, so only the mistakes need fixing
    await page.locator('#wifi-password').fill("it's a secret");
    await page.locator('#wifi-gateway').fill('192.168.1.1');
    await page.locator('#wifi-save').click();
    const success = page.locator('#wifi-message-area .message.success');
    await expect(success).toContainText('Restart the Raspberry Pi');
    await expect(success).toContainText('http://192.168.1.50/admin/');
    expect(readFileSync(file, 'utf-8')).toContain(
      "SSID='School Wi-Fi'\nPASSWORD='it'\\''s a secret'\nIPADDR='192.168.1.50'\nGATEWAY='192.168.1.1'\nDNS='8.8.8.8'\nIPPREFIX='24'\n",
    );
    // The page forgets the password after the save
    await expect(page.locator('#wifi-password')).toHaveValue('');
    await expect(page.locator('#wifi-password')).toHaveAttribute('placeholder', /Leave empty to keep it/);
  });

  test('saved settings: the passwords stay on the device, and an empty box keeps them', async ({ page, server }) => {
    const file = path.join(server.dir, 'wifi.conf');
    writeFileSync(file, '# hall\nSSID="home"\nPASSWORD="home-secret"\nHOTSPOT_SSID="quiz"\nHOTSPOT_PASSWORD="hotspot-secret"\n');
    const reply = page.waitForResponse('**/api/files/wifi');
    await page.goto(`${server.url}/files/`);
    expect(await (await reply).text()).not.toContain('secret');

    await page.locator('.tab[data-tab="wifi"]').click();
    await expect(page.locator('#wifi-ssid')).toHaveValue('home');
    await page.locator('#wifi-hotspot-ssid').fill('quiz room 5');
    // The values survive a look at another tab
    await page.locator('.tab[data-tab="csv"]').click();
    await page.locator('.tab[data-tab="wifi"]').click();
    await page.locator('#wifi-save').click();
    await expect(page.locator('#wifi-message-area .message.success')).toBeVisible();
    expect(readFileSync(file, 'utf-8')).toBe(
      "# hall\nSSID='home'\nPASSWORD='home-secret'\nHOTSPOT_SSID='quiz room 5'\nHOTSPOT_PASSWORD='hotspot-secret'\n",
    );

    // An open hotspot, and no Wi-Fi network anymore
    await page.locator('#wifi-ssid').fill('');
    await page.locator('#wifi-hotspot-open').check();
    await page.locator('#wifi-save').click();
    await expect.poll(() => readFileSync(file, 'utf-8')).toBe("# hall\nHOTSPOT_SSID='quiz room 5'\n");
  });

  test('saved networks: the list, a new one, and which one the device joins', async ({ page, server }) => {
    const file = path.join(server.dir, 'wifi.conf');
    writeFileSync(file, "SSID='Home'\nPASSWORD='home-secret'\nHOTSPOT_SSID='quiz'\n");
    // As the setup page of the device writes them
    saveNetworks(server.dir, {
      office: "# Saved Wi-Fi network: office\nSSID='Office'\nPASSWORD='office-secret'\nIPADDR='10.0.0.5'\nGATEWAY='10.0.0.1'\nDNS='10.0.0.1'\nIPPREFIX='24'\n",
    });
    await page.goto(`${server.url}/files/`);
    await page.locator('.tab[data-tab="wifi"]').click();
    await expect.poll(() => rows(page)).toEqual(['Active settings | Home, automatic address | ', 'office | Office, fixed address 10.0.0.5 | ']);

    // A new network with an automatic address: only the name and the password
    await page.locator('#wifi-add').click();
    await expect(page.locator('#wifi-hotspot-ssid')).toHaveCount(0);
    await page.locator('#wifi-ssid').fill('School Wi-Fi');
    await page.locator('#wifi-password').fill('school-secret');
    await page.locator('#wifi-save').click();
    await expect(page.locator('#wifi-list-message .message.success')).toContainText('press "Use"');
    await expect.poll(() => rows(page)).toEqual([
      'Active settings | Home, automatic address | ',
      'School-Wi-Fi | School Wi-Fi, automatic address | ',
      'office | Office, fixed address 10.0.0.5 | ',
    ]);
    expect(readFileSync(file, 'utf-8')).toContain("SSID='Home'");

    // Use it: the hotspot stays, and the old network goes into the list
    await page.locator('[data-network="School-Wi-Fi"] .wifi-use').click();
    await expect(page.locator('#wifi-list-message .message.success')).toContainText('now in the list as "Home"');
    expect(readFileSync(file, 'utf-8')).toBe("SSID='School Wi-Fi'\nPASSWORD='school-secret'\nHOTSPOT_SSID='quiz'\n");
    await expect.poll(() => rows(page)).toEqual([
      'Active settings | School Wi-Fi, automatic address | ',
      'Home | Home, automatic address | ',
      'School-Wi-Fi | School Wi-Fi, automatic address | in use',
      'office | Office, fixed address 10.0.0.5 | ',
    ]);

    // A change of the saved network does not change the active settings, and the list says so
    await page.locator('[data-network="School-Wi-Fi"] button').first().click();
    await expect(page.locator('#wifi-editor h2')).toHaveText('Saved network: School-Wi-Fi');
    await page.locator('#wifi-password').fill('another-secret');
    await page.locator('#wifi-save').click();
    await expect(page.locator('[data-network="School-Wi-Fi"] .wifi-badge')).toHaveText('in use with other settings');

    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('[data-network="office"] .wifi-delete').click();
    await expect(page.locator('[data-network="office"]')).toHaveCount(0);
    expect(existsSync(path.join(server.dir, 'wifi', 'office.conf'))).toBe(false);
    await expect(page.locator('#wifi-editor h2')).toHaveText('Saved network: School-Wi-Fi');
  });

  test('the text view changes the file itself, and refuses commands', async ({ page, server }) => {
    const file = path.join(server.dir, 'wifi.conf');
    writeFileSync(file, '# hall\nSSID="home"\nPASSWORD="home-secret"\n');
    saveNetworks(server.dir, { school: "SSID='school'\nPASSWORD='school-secret'\n" });
    await page.goto(`${server.url}/files/`);
    await page.locator('.tab[data-tab="wifi"]').click();
    await page.locator('.wifi-view-toggle [data-view="text"]').click();
    const text = page.locator('#wifi-text');
    await expect(text).toHaveValue('# hall\nSSID="home"\nPASSWORD="home-secret"\n');

    await text.fill("# room 5\nSSID='Room 5'\nPASSWORD='room-secret'\nreboot\n");
    await page.locator('#wifi-save').click();
    await expect(page.locator('#wifi-message-area .message.error')).toContainText('Line 4: ');
    expect(readFileSync(file, 'utf-8')).toContain('# hall');

    await text.fill("# room 5\nSSID='Room 5'\nPASSWORD='room-secret'");
    await page.locator('#wifi-save').click();
    await expect(page.locator('#wifi-message-area .message.success')).toContainText('Restart the Raspberry Pi');
    expect(readFileSync(file, 'utf-8')).toBe("# room 5\nSSID='Room 5'\nPASSWORD='room-secret'\n");
    await page.locator('.wifi-view-toggle [data-view="form"]').click();
    await expect(page.locator('#wifi-ssid')).toHaveValue('Room 5');

    // Unsaved changes are not lost without a question, and a saved network has a text too
    await page.locator('#wifi-ssid').fill('Room 6');
    page.once('dialog', (dialog) => void dialog.dismiss());
    await page.locator('[data-network="school"] button').first().click();
    await expect(page.locator('#wifi-ssid')).toHaveValue('Room 6');
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('[data-network="school"] button').first().click();
    await page.locator('.wifi-view-toggle [data-view="text"]').click();
    await expect(text).toHaveValue("SSID='school'\nPASSWORD='school-secret'\n");
    await text.fill("SSID='school'\nPASSWORD='new-secret'\n");
    await page.locator('#wifi-save').click();
    await expect(page.locator('#wifi-message-area .message.success')).toBeVisible();
    expect(readFileSync(path.join(server.dir, 'wifi', 'school.conf'), 'utf-8')).toContain('new-secret');
  });

  test('on a phone the list and the form fit the screen', async ({ page, server }) => {
    saveNetworks(server.dir, { 'a-very-long-name-of-a-saved-network-in-the-school-building': "SSID='The network of the second floor'\nPASSWORD='school-secret'\n" });
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto(`${server.url}/files/`);
    await page.locator('.tab[data-tab="wifi"]').click();
    await page.locator('#wifi-ssid').fill('School Wi-Fi');
    await page.locator('#wifi-fixed').check();
    await expect(page.locator('#wifi-prefix')).toBeVisible();
    expect(await hasHorizontalScroll(page)).toBe(false);
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('.wifi-view-toggle [data-view="text"]').click();
    await expect(page.locator('#wifi-text')).toBeVisible();
    expect(await hasHorizontalScroll(page)).toBe(false);
  });
});
