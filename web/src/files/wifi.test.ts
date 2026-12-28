import { describe, expect, it } from 'vitest';
import { addressText, fileOf, formFromSettings, keepsPassword, networkUrl, settingsFor, type WifiSettings, type WifiState } from './wifi';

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

describe('Wi-Fi networks', () => {
  const fixed: WifiSettings = { ...empty, ssid: 'home', password_set: true, address: 'fixed', ip: '10.0.0.5', gateway: '10.0.0.1', dns: '10.0.0.1', prefix: '16' };
  const school = { ...empty, ssid: 'school', password_set: true };
  const state: WifiState = {
    path: '/mnt/data/wifi.conf',
    settings: { ...fixed, hotspot_ssid: 'quiz' },
    folder: '/mnt/data/wifi',
    networks: [{ name: 'school.5', use: '', settings: school }],
  };

  it('finds the settings and the file of the chosen network', () => {
    expect(settingsFor(state, { kind: 'active' })).toBe(state.settings);
    expect(settingsFor(state, { kind: 'saved', name: 'school.5' })).toBe(school);
    expect(fileOf(state, { kind: 'active' })).toBe('/mnt/data/wifi.conf');
    expect(fileOf(state, { kind: 'saved', name: 'school.5' })).toBe('/mnt/data/wifi/school.5.conf');
    expect(networkUrl('school.5')).toBe('/api/files/wifi/networks/school.5');
  });
  it('a new network is automatic, with the address of the device as a first guess for a fixed one', () => {
    expect(formFromSettings(settingsFor(state, { kind: 'new' }))).toEqual({
      ...formFromSettings(empty),
      address: 'automatic',
      ip: '10.0.0.5',
      gateway: '10.0.0.1',
      dns: '10.0.0.1',
      prefix: '16',
    });
  });
  it('describes the address', () => {
    expect(addressText(fixed)).toBe('fixed address 10.0.0.5');
    expect(addressText(school)).toBe('automatic address');
  });
});
