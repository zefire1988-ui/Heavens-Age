// Lightweight WebSocket relay client with auto-reconnect. No game logic lives here.
import type { ClientMessage, ServerMessage } from '../../shared/protocol';

export class NetClient {
  private ws: WebSocket | null = null;
  private url: string;
  private reconnectT = 1.5;
  private closed = false;
  private queue: ClientMessage[] = [];
  connected = false;
  onMessage: ((msg: ServerMessage) => void) | null = null;
  onStatus: ((connected: boolean) => void) | null = null;

  constructor(url?: string) {
    if (url) this.url = url;
    else {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      this.url = `${proto}://${window.location.host}/ws`;
    }
  }

  connect(): void {
    this.closed = false;
    this.open();
  }

  private open(): void {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(this.url); } catch { this.scheduleReconnect(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true; this.reconnectT = 1.5;
      this.onStatus?.(true);
      const q = this.queue; this.queue = [];
      for (const m of q) this.send(m);
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        this.onMessage?.(msg);
      } catch { /* ignore malformed frames */ }
    };
    ws.onclose = () => {
      if (this.ws === ws) { this.ws = null; this.connected = false; this.onStatus?.(false); }
      if (!this.closed) this.scheduleReconnect();
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }

  private scheduleReconnect(): void {
    const delay = Math.min(10, this.reconnectT);
    this.reconnectT = Math.min(10, this.reconnectT * 1.6);
    window.setTimeout(() => this.open(), delay * 1000);
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.connected && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify(msg)); return; } catch { /* fallthrough to queue */ }
    }
    if (this.queue.length < 40) this.queue.push(msg);
  }

  close(): void { this.closed = true; try { this.ws?.close(); } catch { /* ignore */ } }
}
