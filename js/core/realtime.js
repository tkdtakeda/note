/* =====================================================================
   realtime.js — リアルタイム同期（誰が見ているか・ほかの人の変更）
   ・サーバーで開いたとき：WebSocket（/api/ws）。変更の配信はサーバーが保存後に行う
   ・ファイルで開いたとき：同じ PC の別タブと BroadcastChannel
   ===================================================================== */
(function () {
  'use strict';
  const MN = window.MN;
  const U = MN.util;

  class Realtime {
    constructor(bus) {
      this.bus = bus;
      this.clientId = U.uid('cl');
      this.peers = new Map(); // clientId → {userId, topicId, at, typing, simulated}
      this.mode = 'none';
      this.channel = null;
      this.ws = null;
      this.retry = 0;
      this.everConnected = false;
      setInterval(() => { this.announce(); this.prune(); }, 4000);
      bus.on('ui:change', (e) => { if (e.key === 'topicId' || e.key === 'userId') this.announce(); });
    }

    /** 保存先が決まってから呼ぶ */
    start(mode) {
      if (mode === 'server') { this.mode = 'server'; this.connect(); return; }
      try {
        this.channel = new BroadcastChannel('asa-note-rt');
        this.channel.onmessage = (ev) => this.receive(ev.data);
        this.mode = 'tab';
      } catch (e) { this.mode = 'none'; }
    }

    // ── WebSocket（つながらないときは間をあけて自動でつなぎ直す） ──
    connect() {
      const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/ws';
      let ws;
      try { ws = new WebSocket(url); } catch (e) { this.scheduleReconnect(); return; }
      this.ws = ws;
      ws.onopen = () => {
        const wasDown = this.everConnected;
        this.everConnected = true;
        this.retry = 0;
        this.bus.emit('realtime:status', { state: 'online' });
        this.announce();
        if (wasDown) MN.store.resync(); // 切れていたあいだの変更を取り込む
      };
      ws.onmessage = (ev) => { try { this.receive(JSON.parse(ev.data)); } catch (e) { /* 読めない通知は捨てる */ } };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.bus.emit('realtime:status', { state: 'offline', retryIn: this.nextDelay() });
        this.scheduleReconnect();
      };
    }
    nextDelay() { return Math.min(30000, 1000 * Math.pow(2, this.retry)); }
    scheduleReconnect() { const d = this.nextDelay(); this.retry++; setTimeout(() => this.connect(), d); }

    send(msg) {
      const m = Object.assign({ from: this.clientId }, msg);
      try {
        if (this.mode === 'server' && this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
        else if (this.mode === 'tab' && this.channel) this.channel.postMessage(m);
      } catch (e) { /* 送れなくても続ける */ }
    }
    /** 変更を配る。サーバーで開いたときは、サーバーが保存後に配るのでここでは送らない */
    broadcast(ops) { if (this.mode === 'tab') this.send({ type: 'ops', ops }); }
    announce(typing) { this.send({ type: 'presence', userId: MN.ui.state.userId, topicId: MN.ui.state.topicId, typing: !!typing }); }

    receive(msg) {
      if (!msg || msg.from === this.clientId) return;
      if (msg.type === 'ops') MN.store.commit(msg.ops, { origin: 'remote' });
      else if (msg.type === 'presence') {
        this.peers.set(msg.from, { userId: msg.userId, topicId: msg.topicId, typing: msg.typing, at: Date.now() });
        this.bus.emit('presence:change');
      } else if (msg.type === 'bye') { this.peers.delete(msg.from); this.bus.emit('presence:change'); }
      else if (msg.type === 'resync') MN.store.resync();
    }
    prune() {
      let changed = false;
      const now = Date.now();
      for (const [k, p] of this.peers) if (!p.simulated && now - p.at > 12000) { this.peers.delete(k); changed = true; }
      if (changed) this.bus.emit('presence:change');
    }
    /** その話題をいま見ている、ほかの人（重複は除く） */
    viewersOf(topicId) {
      const ids = new Map();
      for (const p of this.peers.values()) if (p.userId && (!topicId || p.topicId === topicId) && p.userId !== MN.ui.state.userId) ids.set(p.userId, p);
      return Array.from(ids.entries()).map(([userId, p]) => ({ userId, typing: p.typing, topicId: p.topicId }));
    }
    /** 体験用：ほかの人が同じ話題を見ている・書いている状態をつくる */
    simulate(userId, topicId, opt) {
      const key = 'sim_' + userId;
      this.peers.set(key, { userId, topicId, typing: !!(opt && opt.typing), at: Date.now(), simulated: true });
      this.bus.emit('presence:change');
      return () => { this.peers.delete(key); this.bus.emit('presence:change'); };
    }
    describe() {
      if (this.mode === 'server') return 'サーバー経由で全員と即時同期（WebSocket）';
      if (this.mode === 'tab') return '同じ PC の別タブと即時同期';
      return '同期なし';
    }
  }

  MN.realtime = new Realtime(MN.bus);
  window.addEventListener('beforeunload', () => MN.realtime.send({ type: 'bye' }));
})();
