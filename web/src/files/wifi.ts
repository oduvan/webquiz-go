// The Wi-Fi settings of a Raspberry Pi: the answer of GET /api/files/wifi and
// the form made from it. The types mirror internal/wifi (Settings, Change).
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
