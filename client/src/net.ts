// Verbinding met de server, met automatisch opnieuw verbinden na een storing.
import { CLOSE, type ClientMsg, type ServerMsg } from '../../shared/protocol.ts';

interface Handlers {
  message: (m: ServerMsg) => void;
  lost: () => void;
  /** Definitief gestopt; opnieuw verbinden heeft geen zin. */
  ended: (reason: string) => void;
}

export function connect(key: string, color: number, on: Handlers) {
  let ws: WebSocket;
  let attempt = 0;
  const final = new Set<number>(Object.values(CLOSE));

  const send = (m: ClientMsg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => send({ t: 'hello', key, color });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === 'welcome') attempt = 0;
      on.message(m);
    };
    ws.onclose = (e) => {
      if (final.has(e.code)) { on.ended(e.reason); return; }
      on.lost();
      setTimeout(open, Math.min(8000, 1000 * 2 ** attempt++));
    };
  };
  open();
  return send;
}
