import { useEffect, useState, type ReactNode } from 'react';
import { getWithSession, readJson, sendJson } from './api';
import { filesText as T } from './texts';
import { inputClass, Message, primaryButton } from './ui';
import { formFromSettings, keepsPassword, type WifiForm, type WifiSettings } from './wifi';

interface Reply {
  path?: string;
  settings?: WifiSettings;
  message?: string;
  error?: string;
  errors?: string[];
}

type Notice = { type: 'success' | 'error'; text: string; errors?: string[] } | null;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4 rounded border border-[var(--border)] p-3">
      <h3 className="mb-2 mt-0 font-bold">{title}</h3>
      {children}
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <div className="mb-3 text-xs opacity-70">{children}</div>;
}

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'password';
  placeholder?: string;
  disabled?: boolean;
}

function Field({ id, label, value, onChange, type = 'text', placeholder, disabled }: FieldProps) {
  return (
    <div className="mb-3">
      <label htmlFor={id} className="mb-1 block font-bold">
        {label}
      </label>
      <input
        type={type}
        id={id}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        // These are not logins: no saved passwords, no "corrections" on a phone
        autoComplete={type === 'password' ? 'new-password' : 'off'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass + ' box-border w-full max-w-md disabled:opacity-50'}
      />
    </div>
  );
}

// The Wi-Fi tab: a form for wifi.conf. There is no text view of the file on
// purpose, see internal/wifi.
export function WifiEditor() {
  const [path, setPath] = useState('');
  const [saved, setSaved] = useState<WifiSettings | null>(null);
  const [form, setForm] = useState<WifiForm | null>(null);
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const show = (reply: Reply) => {
    if (!reply.settings) return;
    setPath(reply.path ?? '');
    setSaved(reply.settings);
    setForm(formFromSettings(reply.settings));
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await getWithSession('/api/files/wifi');
        const reply = await readJson<Reply>(response);
        if (cancelled) return;
        if (response.ok) show(reply);
        else setNotice({ type: 'error', text: reply.error || T.wifiFailedToLoad });
      } catch (error) {
        if (!cancelled) setNotice({ type: 'error', text: T.error((error as Error).message) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!saved || !form) {
    return (
      <div id="wifi-tab" className="my-3">
        {notice ? <Message type={notice.type}>{notice.text}</Message> : T.wifiLoading}
      </div>
    );
  }

  const change = (patch: Partial<WifiForm>) => setForm({ ...form, ...patch });
  const passwordType = showPasswords ? 'text' : 'password';
  const hasNetwork = form.ssid.trim() !== '';
  const hasHotspot = form.hotspot_ssid.trim() !== '';

  const save = async () => {
    setNotice(null);
    setSaving(true);
    try {
      const response = await sendJson('/api/files/wifi', 'PUT', form);
      const reply = await readJson<Reply>(response);
      if (response.ok && reply.settings) {
        show(reply);
        const fixed = reply.settings.address === 'fixed' ? ' ' + T.wifiNewAddress(reply.settings.ip) : '';
        setNotice({ type: 'success', text: (reply.message ?? '') + fixed });
      } else {
        setNotice({ type: 'error', text: reply.error || T.wifiFailedToSave, errors: reply.errors });
      }
    } catch (error) {
      setNotice({ type: 'error', text: T.error((error as Error).message) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div id="wifi-tab">
      <div className="my-3 font-bold">
        {T.wifiFile} <span className="break-all font-normal opacity-70">{path}</span>
      </div>
      <p className="mb-3 mt-0 text-sm">{T.wifiIntro}</p>

      <Section title={T.wifiNetwork}>
        <Note>{T.wifiNetworkNote}</Note>
        <Field id="wifi-ssid" label={T.wifiSsid} value={form.ssid} onChange={(ssid) => change({ ssid })} />
        <Field
          id="wifi-password"
          label={T.wifiPassword}
          type={passwordType}
          value={form.password}
          placeholder={keepsPassword(form, saved) ? T.wifiPasswordSaved : T.wifiPasswordNew}
          disabled={!hasNetwork}
          onChange={(password) => change({ password })}
        />
        <label className="mb-1 flex items-center gap-2">
          <input
            type="radio"
            name="wifi-address"
            id="wifi-automatic"
            checked={form.address === 'automatic'}
            disabled={!hasNetwork}
            onChange={() => change({ address: 'automatic' })}
          />
          {T.wifiAutomatic}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="wifi-address"
            id="wifi-fixed"
            checked={form.address === 'fixed'}
            disabled={!hasNetwork}
            onChange={() => change({ address: 'fixed' })}
          />
          {T.wifiFixed}
        </label>
        {hasNetwork && form.address === 'fixed' && (
          <div id="wifi-fixed-fields" className="ml-6 mt-2 max-md:ml-0">
            <Note>{T.wifiFixedNote}</Note>
            <Field id="wifi-ip" label={T.wifiIp} value={form.ip} placeholder="192.168.1.50" onChange={(ip) => change({ ip })} />
            <Field id="wifi-gateway" label={T.wifiGateway} value={form.gateway} placeholder="192.168.1.1" onChange={(gateway) => change({ gateway })} />
            <Field id="wifi-dns" label={T.wifiDns} value={form.dns} onChange={(dns) => change({ dns })} />
            <Field id="wifi-prefix" label={T.wifiPrefix} value={form.prefix} onChange={(prefix) => change({ prefix })} />
            <Note>{T.wifiPrefixNote}</Note>
          </div>
        )}
      </Section>

      <Section title={T.wifiHotspot}>
        <Note>{T.wifiHotspotNote}</Note>
        <Field id="wifi-hotspot-ssid" label={T.wifiHotspotSsid} value={form.hotspot_ssid} onChange={(name) => change({ hotspot_ssid: name })} />
        <Field
          id="wifi-hotspot-password"
          label={T.wifiPassword}
          type={passwordType}
          value={form.hotspot_password}
          placeholder={saved.hotspot_password_set ? T.wifiPasswordSaved : T.wifiPasswordNew}
          disabled={!hasHotspot || form.hotspot_open}
          onChange={(password) => change({ hotspot_password: password })}
        />
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            id="wifi-hotspot-open"
            checked={form.hotspot_open}
            disabled={!hasHotspot}
            onChange={(event) => change({ hotspot_open: event.target.checked })}
          />
          {T.wifiHotspotOpen}
        </label>
      </Section>

      <label className="mb-3 flex items-center gap-2">
        <input type="checkbox" id="wifi-show-passwords" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
        {T.wifiShowPasswords}
      </label>
      <button type="button" id="wifi-save" className={primaryButton} disabled={saving} onClick={() => void save()}>
        {T.wifiSave}
      </button>
      <div id="wifi-message-area">
        {notice && (
          <Message type={notice.type}>
            {notice.text}
            {notice.errors && notice.errors.length > 0 && (
              <ul className="ml-5 list-disc">
                {notice.errors.map((error, index) => (
                  <li key={index}>{error}</li>
                ))}
              </ul>
            )}
          </Message>
        )}
      </div>
    </div>
  );
}
