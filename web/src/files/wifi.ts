// The Wi-Fi settings of a Raspberry Pi: the answer of GET /api/files/wifi and
// the form made from it. The types mirror internal/wifi (Settings, Network,
// Change) and internal/server/wifi.go (wifiReply).
import { filesText as T } from './texts';

export const WIFI_URL = '/api/files/wifi';

export function networkUrl(name: string): string {
  return `${WIFI_URL}/networks/${encodeURIComponent(name)}`;
}

export interface WifiSettings {
  ssid: string;
  password_set: boolean;
  address: 'automatic' | 'fixed';
  ip: string;
  gateway: string;
  dns: string;
  prefix: string;
  hotspot_ssid: string;
  hotspot_password_set: boolean;
}

export interface WifiNetwork {
  name: string;
  use: '' | 'in_use' | 'differs'; // whether wifi.conf has this network, or has it with other settings
  settings: WifiSettings;
}

export interface WifiState {
  path: string; // wifi.conf, which the device reads when it starts
  settings: WifiSettings;
  folder: string;
  networks: WifiNetwork[];
}

export type WifiReply = Partial<WifiState> & {
  message?: string;
  name?: string; // the file of a new network
  error?: string;
  errors?: string[];
};

// What the editor changes.
export type Selected = { kind: 'active' } | { kind: 'saved'; name: string } | { kind: 'new' };

export interface WifiForm {
  ssid: string;
  password: string; // empty keeps the saved password
  address: 'automatic' | 'fixed';
  ip: string;
  gateway: string;
  dns: string;
  prefix: string;
  hotspot_ssid: string;
  hotspot_password: string; // empty keeps the saved password
  hotspot_open: boolean;
}

export function formFromSettings(settings: WifiSettings): WifiForm {
  return {
    ssid: settings.ssid,
    password: '',
    address: settings.address,
    ip: settings.ip,
    gateway: settings.gateway,
    dns: settings.dns || '8.8.8.8',
    prefix: settings.prefix || '24',
    hotspot_ssid: settings.hotspot_ssid,
    hotspot_password: '',
    // A saved hotspot without a password is an open one
    hotspot_open: settings.hotspot_ssid !== '' && !settings.hotspot_password_set,
  };
}

// The saved password belongs to the saved network, so another name needs a new one.
export function keepsPassword(form: WifiForm, saved: WifiSettings): boolean {
  return saved.password_set && form.ssid.trim() === saved.ssid;
}

const NO_SETTINGS: WifiSettings = {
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

// The settings that the editor starts with. A new network gets the address
// values of the device as a first guess, but an automatic address, as on the
// setup page of the device.
export function settingsFor(state: WifiState, selected: Selected): WifiSettings {
  if (selected.kind === 'active') return state.settings;
  if (selected.kind === 'saved') return state.networks.find((network) => network.name === selected.name)?.settings ?? NO_SETTINGS;
  const { ip, gateway, dns, prefix } = state.settings;
  return { ...NO_SETTINGS, ip, gateway, dns, prefix };
}

export function fileOf(state: WifiState, selected: Selected): string {
  return selected.kind === 'saved' ? `${state.folder}/${selected.name}.conf` : state.path;
}

export function addressText(settings: WifiSettings): string {
  return settings.address === 'fixed' ? T.wifiFixedAddress(settings.ip) : T.wifiAutomaticAddress;
}

export const NEW_NETWORK_TEXT = "SSID=''\nPASSWORD=''\n";
