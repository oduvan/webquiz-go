import { adminSession } from '../shared/session';
import type { Json } from './api';

// The admin WebSocket (/ws/admin): students waiting for approval, the tunnel
// status, file transfer requests and "answers shown" news. After a lost
// connection it connects again in 5 seconds, like the old page. When the
// server refuses it because the session has ended, onSessionEnded runs; true
// means "do not try again". Returns a function that closes the socket for good.
export function connectAdminSocket(onMessage: (data: Json) => void, onSessionEnded: () => boolean): () => void {
  let socket: WebSocket | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    if (socket) socket.close();
  };

  const connect = () => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let opened = false;
    socket = new WebSocket(`${protocol}//${window.location.host}/ws/admin`);
    socket.onopen = () => {
      opened = true;
    };
    socket.onmessage = (event) => {
      try {
        onMessage(JSON.parse(event.data));
      } catch (error) {
        console.error('Error parsing admin WebSocket message:', error);
      }
    };
    socket.onclose = () => {
      if (stopped) return;
      timer = setTimeout(connect, 5000);
      // Refused before it opened: the server is away, or the session has ended
      if (!opened) {
        void adminSession().then((session) => {
          if (session === 'none' && !stopped && onSessionEnded()) stop();
        });
      }
    };
    socket.onerror = (error) => {
      console.error('Admin WebSocket error:', error);
    };
  };

  connect();
  return stop;
}
