import { useState, type ReactNode } from 'react';
import { getWithSession, readJson, sendJson } from './api';
import { filesText as T } from './texts';
import { inputClass, Message, primaryButton, ViewToggle } from './ui';
import {
  fileOf,
  formFromSettings,
  keepsPassword,
  networkUrl,
  NEW_NETWORK_TEXT,
  settingsFor,
  WIFI_URL,
  type Selected,
  type WifiForm,
  type WifiReply,
  type WifiState,
} from './wifi';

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

interface Props {
  state: WifiState;
  selected: Selected; // what this editor changes; another one means a new editor
  onDirty: (dirty: boolean) => void;
  onSaved: (reply: WifiReply) => void;
}

// The editor of one file: wifi.conf or a saved network. The form and the text
// are two views of the file, as in the Config tab. The form never has the
// saved passwords; the text is the whole file, so it does.
export function WifiEditor({ state, selected, onDirty, onSaved }: Props) {
  const isActive = selected.kind === 'active';
  const isNew = selected.kind === 'new';
  const saved = settingsFor(state, selected);

  const [view, setView] = useState<'form' | 'text'>('form');
  const [name, setName] = useState('');
  const [form, setForm] = useState<WifiForm>(() => formFromSettings(saved));
  const [text, setText] = useState('');
  const [changed, setChanged] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const markChanged = (value: boolean) => {
    setChanged(value);
    onDirty(value);
  };
  const change = (patch: Partial<WifiForm>) => {
    setForm({ ...form, ...patch });
    markChanged(true);
  };
  const passwordType = showPasswords ? 'text' : 'password';
  const hasNetwork = form.ssid.trim() !== '';
  const hasHotspot = form.hotspot_ssid.trim() !== '';
  const url = selected.kind === 'saved' ? networkUrl(selected.name) : WIFI_URL;

  const switchView = async (next: 'form' | 'text') => {
    if (next === view || busy) return;
    if (changed && !window.confirm(T.unsavedChanges)) return;
    setNotice(null);
    if (next === 'form') {
      setForm(formFromSettings(saved));
    } else if (isNew) {
      setText(NEW_NETWORK_TEXT);
    } else {
      setBusy(true);
      try {
        const response = await getWithSession(url + '/text');
        const reply = await readJson<{ content?: string; error?: string }>(response);
        if (!response.ok || typeof reply.content !== 'string') {
          setNotice({ type: 'error', text: reply.error || T.wifiFailedToLoad });
          return;
        }
        setText(reply.content);
      } catch (error) {
        setNotice({ type: 'error', text: T.error((error as Error).message) });
        return;
      } finally {
        setBusy(false);
      }
    }
    markChanged(false);
    setView(next);
  };

  const save = async () => {
    setNotice(null);
    setBusy(true);
    try {
      const body = { ...(view === 'form' ? form : { content: text }), ...(isNew ? { name } : {}) };
      const response = await sendJson(isNew ? WIFI_URL + '/networks' : url, isNew ? 'POST' : 'PUT', body);
      const reply = await readJson<WifiReply>(response);
      if (response.ok && reply.settings && reply.networks) {
        const settings = settingsFor(reply as WifiState, selected);
        setForm(formFromSettings(settings));
        setChanged(false);
        const fixed = isActive && settings.address === 'fixed' ? ' ' + T.wifiNewAddress(settings.ip) : '';
        setNotice({ type: 'success', text: (reply.message ?? '') + fixed });
        onSaved(reply);
      } else {
        setNotice({ type: 'error', text: reply.error || T.wifiFailedToSave, errors: reply.errors });
      }
    } catch (error) {
      setNotice({ type: 'error', text: T.error((error as Error).message) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="wifi-editor">
      <h2 className="mb-1 mt-0 text-lg font-bold">
        {isActive ? T.wifiActive : isNew ? T.wifiNewNetwork : T.wifiSavedNetwork(selected.name)}
      </h2>
      {!isNew && (
        <div className="mb-3">
          {T.wifiFile} <span className="wifi-path break-all opacity-70">{fileOf(state, selected)}</span>
        </div>
      )}
      <ViewToggle
        className="wifi-view-toggle"
        view={view}
        views={[
          ['form', T.formView],
          ['text', T.wifiTextView],
        ]}
        onChange={(next) => void switchView(next)}
      />

      {isNew && (
        <>
          <Field
            id="wifi-name"
            label={T.wifiName}
            value={name}
            onChange={(value) => {
              setName(value);
              markChanged(true);
            }}
          />
          <Note>{T.wifiNameNote}</Note>
        </>
      )}

      {view === 'text' ? (
        <div id="wifi-text-view" className="mb-3">
          <Note>{T.wifiTextNote}</Note>
          <textarea
            id="wifi-text"
            aria-label={T.wifiFile}
            rows={16}
            value={text}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => {
              setText(event.target.value);
              markChanged(true);
            }}
            className={inputClass + ' box-border w-full font-mono text-sm'}
          />
        </div>
      ) : (
        <div id="wifi-form-view">
          <Section title={T.wifiNetwork}>
            {isActive && <Note>{T.wifiNetworkNote}</Note>}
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

          {isActive && (
            <Section title={T.wifiHotspot}>
              <Note>{T.wifiHotspotNote}</Note>
              <Field id="wifi-hotspot-ssid" label={T.wifiHotspotSsid} value={form.hotspot_ssid} onChange={(value) => change({ hotspot_ssid: value })} />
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
          )}

          <label className="mb-3 flex items-center gap-2">
            <input type="checkbox" id="wifi-show-passwords" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
            {T.wifiShowPasswords}
          </label>
        </div>
      )}

      <button type="button" id="wifi-save" className={primaryButton} disabled={busy} onClick={() => void save()}>
        {isActive ? T.wifiSave : T.wifiSaveNetwork}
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
