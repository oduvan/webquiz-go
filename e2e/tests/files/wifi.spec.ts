// The Wi-Fi tab of the file manager, which only a Raspberry Pi with the
// ready-made image has: its start script sets WEBQUIZ_WIFI_CONF.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '../../fixtures/helpers';
import { hasHorizontalScroll } from '../../fixtures/quiz';

const TRUSTED = { admin: { master_key: 'test123', trusted_ips: ['127.0.0.1'] } };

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

  test('on a phone the form fits the screen', async ({ page, server }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto(`${server.url}/files/`);
    await page.locator('.tab[data-tab="wifi"]').click();
    await page.locator('#wifi-ssid').fill('School Wi-Fi');
    await page.locator('#wifi-fixed').check();
    await expect(page.locator('#wifi-prefix')).toBeVisible();
    expect(await hasHorizontalScroll(page)).toBe(false);
  });
});
