import { describe, expect, it } from 'vitest';
import { formFromSettings, keepsPassword, type WifiSettings } from './wifi';

const empty: WifiSettings = {
  ssid: '',
  password_set: false,
  address: 'automatic',
  ip: '',
  gateway: '',
  dns: '',
  prefix: '',
  hotspot_ssid: '',
  hotspot_password_set: false,
};

describe('Wi-Fi form', () => {
  it('starts with the usual DNS server and prefix, and no open hotspot', () => {
    expect(formFromSettings(empty)).toMatchObject({ ssid: '', password: '', dns: '8.8.8.8', prefix: '24', hotspot_open: false });
  });
  it('shows a saved hotspot without a password as open', () => {
    expect(formFromSettings({ ...empty, hotspot_ssid: 'quiz' }).hotspot_open).toBe(true);
    expect(formFromSettings({ ...empty, hotspot_ssid: 'quiz', hotspot_password_set: true }).hotspot_open).toBe(false);
  });
  it('keeps the saved password only for the same network', () => {
    const saved = { ...empty, ssid: 'home', password_set: true };
    const form = formFromSettings(saved);
    expect(keepsPassword({ ...form, ssid: ' home ' }, saved)).toBe(true);
    expect(keepsPassword({ ...form, ssid: 'school' }, saved)).toBe(false);
    expect(keepsPassword(form, { ...saved, password_set: false })).toBe(false);
  });
});
