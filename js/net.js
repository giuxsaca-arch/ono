// Collegamento 1 contro 1. Ognuno è autorevole sulla propria posizione e sulla propria vita.
// Due strade con la stessa interfaccia:
//  - gioco avviato da server.js: stanze sul server locale (WebSocket)
//  - gioco pubblicato come pagina: collegamento diretto tra i due browser (WebRTC),
//    con il servizio pubblico PeerJS usato solo per farli incontrare.
const SYLLABLES = ['PA', 'TS', 'WOW', 'ZIU', 'BUM', 'PIU', 'BRR', 'FIU', 'TOK', 'SCI', 'ZAK', 'GNI', 'VRR', 'KRA', 'SPLA', 'DON'];
const PREFIX = 'ono-duello-';
const SILENCE = 12000;

export const DIRECT = !(['localhost', '127.0.0.1'].includes(location.hostname) || location.port === '8421')
  || new URLSearchParams(location.search).has('diretto');

const newCode = () => Array.from({ length: 4 }, () => SYLLABLES[Math.floor(Math.random() * SYLLABLES.length)]).join('-');
const peerId = (code) => PREFIX + code.toLowerCase();

export class Net {
  constructor(handlers) {
    this.handlers = handlers;
    this.socket = null;
    this.peer = null;
    this.link = null;
    addEventListener('pagehide', () => this.leave());
  }

  async ask(message) {
    if (DIRECT) return this.meet(message);
    await this.connect();
    this.socket.send(JSON.stringify(message));
  }

  game(message) {
    if (this.link?.open) this.link.send({ t: 'g', m: message });
    else if (this.socket?.readyState === 1) this.socket.send(JSON.stringify({ t: 'g', m: message }));
  }

  leave() {
    clearInterval(this.watch);
    const { link, peer } = this;
    this.link = this.peer = null;
    if (link?.open) link.send({ t: 'left' });
    if (peer) setTimeout(() => peer.destroy(), 150);
    if (this.socket?.readyState === 1) this.socket.send(JSON.stringify({ t: 'leave' }));
  }

  // --- Server locale ---
  connect() {
    if (this.socket?.readyState === 1) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
      const socket = new WebSocket(`${scheme}://${location.host}`);
      this.socket = socket;
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error('Il server dei duelli non risponde. Avvia il gioco con AVVIA.bat.'));
      socket.onclose = () => this.handlers.closed?.();
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.t === 'g') this.deliver(message.m);
        else this.handlers[message.t]?.(message);
      };
    });
  }

  // --- Da browser a browser ---
  async library() {
    if (window.Peer) return;
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/peerjs.min.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Non riesco a caricare il modulo di rete.'));
      document.head.append(script);
    });
  }

  openPeer(id) {
    return new Promise((resolve, reject) => {
      const peer = id ? new window.Peer(id) : new window.Peer();
      const timer = setTimeout(() => {
        peer.destroy();
        reject(new Error('Il servizio di incontro non risponde. Controlla la connessione e riprova.'));
      }, 15000);
      peer.on('open', () => {
        clearTimeout(timer);
        resolve(peer);
      });
      peer.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  async meet({ t, code, name }) {
    if (t === 'leave') {
      this.leave();
      return;
    }
    this.leave();
    await this.library();
    if (t === 'host') {
      let peer;
      let room;
      for (let attempt = 0; !peer; attempt++) {
        room = newCode();
        try {
          peer = await this.openPeer(peerId(room));
        } catch (error) {
          if (error.type !== 'unavailable-id' || attempt > 3) throw this.readable(error);
        }
      }
      this.peer = peer;
      this.handlers.code?.({ code: room });
      peer.on('connection', (link) => {
        // La stanza è per due: chi arriva dopo viene salutato.
        if (this.link) {
          link.on('open', () => link.close());
          return;
        }
        this.attach(link, 0, link.metadata?.name);
        link.on('open', () => {
          link.send({ t: 'hello', name });
          this.begin(0, link.metadata?.name);
        });
      });
      return;
    }
    const wanted = String(code || '').trim().toUpperCase().replace(/\s+/g, '-');
    if (!/^[A-Z]+(-[A-Z]+){2,3}$/.test(wanted)) {
      this.handlers.nocode?.();
      return;
    }
    let peer;
    try {
      peer = await this.openPeer();
    } catch (error) {
      throw this.readable(error);
    }
    this.peer = peer;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Il rivale c’è, ma le due reti non si lasciano collegare. Provate da un’altra connessione, per esempio l’hotspot del telefono.')), 20000);
      peer.on('error', (error) => {
        clearTimeout(timer);
        if (error.type === 'peer-unavailable') {
          this.handlers.nocode?.();
          resolve();
        } else reject(this.readable(error));
      });
      const link = peer.connect(peerId(wanted), { reliable: true, serialization: 'json', metadata: { name } });
      this.attach(link, 1);
      link.on('open', () => {
        clearTimeout(timer);
        resolve();
      });
    }).catch((error) => {
      this.leave();
      throw error;
    });
  }

  attach(link) {
    this.link = link;
    this.seen = Date.now();
    link.on('data', (message) => {
      if (this.link !== link || !message) return;
      this.seen = Date.now();
      if (message.t === 'g') this.deliver(message.m);
      else if (message.t === 'hello') this.begin(1, message.name);
      else if (message.t === 'left') this.lost(link);
    });
    link.on('close', () => this.lost(link));
    link.on('error', () => this.lost(link));
  }

  begin(side, rival) {
    this.seen = Date.now();
    clearInterval(this.watch);
    this.watch = setInterval(() => {
      if (Date.now() - this.seen > SILENCE) this.lost(this.link);
    }, 1000);
    this.handlers.ready?.({ side, rival: String(rival || 'Rivale').slice(0, 16) });
  }

  lost(link) {
    if (!link || this.link !== link) return;
    this.leave();
    this.handlers.left?.();
  }

  // I messaggi arrivano da un altro computer: uno malformato non deve fermare il gioco.
  deliver(message) {
    try {
      this.handlers.game?.(message);
    } catch (error) {
      console.warn('Messaggio di rete ignorato', error);
    }
  }

  readable(error) {
    if (!error.type) return error;
    return new Error({
      network: 'Connessione al servizio di incontro persa. Riprova.',
      'browser-incompatible': 'Questo browser non supporta i duelli diretti.',
    }[error.type] || `Collegamento non riuscito (${error.type}).`);
  }
}
