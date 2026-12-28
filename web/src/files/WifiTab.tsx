import { useEffect, useState } from 'react';
import { getWithSession, readJson, sendJson } from './api';
import { filesText as T } from './texts';
import { linkButton, Message, primaryButton } from './ui';
import { addressText, networkUrl, WIFI_URL, type Selected, type WifiNetwork, type WifiReply, type WifiState } from './wifi';
import { WifiEditor } from './WifiEditor';

type Notice = { type: 'success' | 'error'; text: string } | null;

function same(a: Selected, b: Selected): boolean {
  return a.kind === b.kind && (a.kind !== 'saved' || a.name === (b as { name: string }).name);
}

// The Wi-Fi tab: wifi.conf, which the device reads when it starts, the list of
// saved networks, and an editor for the chosen one.
export function WifiTab() {
  const [state, setState] = useState<WifiState | null>(null);
  const [selected, setSelected] = useState<Selected>({ kind: 'active' });
  const [version, setVersion] = useState(0); // another number opens the editor again
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await getWithSession(WIFI_URL);
        const reply = await readJson<WifiReply>(response);
        if (cancelled) return;
        if (response.ok && reply.settings) setState(reply as WifiState);
        else setNotice({ type: 'error', text: reply.error || T.wifiFailedToLoad });
      } catch (error) {
        if (!cancelled) setNotice({ type: 'error', text: T.error((error as Error).message) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state) {
    return (
      <div id="wifi-tab" className="my-3">
        {notice ? <Message type={notice.type}>{notice.text}</Message> : T.wifiLoading}
      </div>
    );
  }

  const open = (next: Selected) => {
    setSelected(next);
    setVersion((n) => n + 1);
    setDirty(false);
  };
  const mayLeave = () => !dirty || window.confirm(T.unsavedChanges);
  const choose = (next: Selected) => {
    if (same(next, selected) || !mayLeave()) return;
    setNotice(null);
    open(next);
  };

  const onSaved = (reply: WifiReply) => {
    setState(reply as WifiState);
    setDirty(false);
    if (reply.name) {
      // A new network: from now on the editor changes its file
      setNotice({ type: 'success', text: reply.message ?? '' });
      open({ kind: 'saved', name: reply.name });
    } else {
      setNotice(null);
    }
  };

  // "Use" and "Delete" change the files at once. next is what the editor opens
  // then; null leaves it as it is.
  const act = async (url: string, method: string, next: Selected | null) => {
    setNotice(null);
    setBusy(true);
    try {
      const response = await sendJson(url, method, {});
      const reply = await readJson<WifiReply>(response);
      if (response.ok && reply.settings) {
        setState(reply as WifiState);
        setNotice({ type: 'success', text: reply.message ?? '' });
        if (next) open(next);
      } else {
        setNotice({ type: 'error', text: reply.error || T.wifiFailedToSave });
      }
    } catch (error) {
      setNotice({ type: 'error', text: T.error((error as Error).message) });
    } finally {
      setBusy(false);
    }
  };
  const use = (network: WifiNetwork) => {
    if (mayLeave()) void act(networkUrl(network.name) + '/use', 'POST', { kind: 'active' });
  };
  const remove = (network: WifiNetwork) => {
    if (!window.confirm(T.wifiDeleteQuestion(network.name))) return;
    const isOpen = same(selected, { kind: 'saved', name: network.name });
    void act(networkUrl(network.name), 'DELETE', isOpen ? { kind: 'active' } : null);
  };

  const row = (chosen: boolean) =>
    'wifi-row flex flex-wrap items-center gap-x-3 gap-y-1 rounded border p-2 ' +
    (chosen ? 'selected border-blue-600' : 'border-[var(--border)]');
  const describe = (settings: WifiState['settings']) => (
    <span className="min-w-0 break-words text-sm opacity-80">
      {settings.ssid ? `${settings.ssid}, ${addressText(settings)}` : T.wifiNoNetwork}
    </span>
  );

  return (
    <div id="wifi-tab">
      <p className="my-3 text-sm">{T.wifiIntro}</p>

      <div id="wifi-list" className="mb-4 flex flex-col gap-2">
        <div className={row(selected.kind === 'active')} data-network="">
          <button type="button" className={linkButton + ' font-bold'} onClick={() => choose({ kind: 'active' })}>
            {T.wifiActive}
          </button>
          {describe(state.settings)}
        </div>

        <div className="mt-2 font-bold">
          {T.wifiSavedNetworks} <span className="break-all font-normal opacity-70">{state.folder}</span>
        </div>
        {state.networks.length === 0 && <div className="text-sm opacity-70">{T.wifiNoSaved}</div>}
        {state.networks.map((network) => (
          <div key={network.name} className={row(same(selected, { kind: 'saved', name: network.name }))} data-network={network.name}>
            <button type="button" className={linkButton + ' break-all text-left font-bold'} onClick={() => choose({ kind: 'saved', name: network.name })}>
              {network.name}
            </button>
            {describe(network.settings)}
            <span className="ml-auto flex items-center gap-3">
              {network.use !== '' && (
                <span className="wifi-badge rounded bg-green-100 px-2 py-0.5 text-xs text-green-900 dark:bg-green-950 dark:text-green-200">
                  {network.use === 'in_use' ? T.wifiInUse : T.wifiDiffers}
                </span>
              )}
              {network.use !== 'in_use' && (
                <button type="button" className={linkButton + ' wifi-use'} title={T.wifiUseTitle} disabled={busy} onClick={() => use(network)}>
                  {T.wifiUse}
                </button>
              )}
              <button type="button" className={linkButton + ' wifi-delete !text-red-600 dark:!text-red-400'} disabled={busy} onClick={() => remove(network)}>
                {T.wifiDelete}
              </button>
            </span>
          </div>
        ))}
        <div>
          <button type="button" id="wifi-add" className={primaryButton} disabled={selected.kind === 'new'} onClick={() => choose({ kind: 'new' })}>
            {T.wifiAdd}
          </button>
        </div>
      </div>
      <div id="wifi-list-message">{notice && <Message type={notice.type}>{notice.text}</Message>}</div>

      <WifiEditor key={version} state={state} selected={selected} onDirty={setDirty} onSaved={onSaved} />
    </div>
  );
}
