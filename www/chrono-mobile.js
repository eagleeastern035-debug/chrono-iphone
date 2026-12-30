/* =========================================================
   时序 Chrono · iOS / Capacitor 原生桥接
   仅在 iPhone 原生 App 内生效；Windows / macOS / 普通浏览器下自动静默
   ========================================================= */
(function () {
  'use strict';

  const C = window.Capacitor;
  let bridge = C && C.Plugins && C.Plugins.ChronoBridge ? C.Plugins.ChronoBridge : null;
  // Capacitor 8 需要在 JS 侧主动 registerPlugin 才会生成插件代理
  if (!bridge && C && typeof C.registerPlugin === 'function') {
    try { bridge = C.registerPlugin('ChronoBridge'); } catch (e) { bridge = null; }
  }
  const isIOS = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform()) && !!bridge;
  let lastSync = 0;

  function call(name, payload) {
    if (!bridge || typeof bridge[name] !== 'function') return Promise.resolve(null);
    try {
      return Promise.resolve(bridge[name](payload || {})).catch(() => null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function parseDateTime(s) {
    const [dp, tp] = String(s || '').split('T');
    const [y, m, d] = (dp || '').split('-').map(Number);
    const [hh, mm] = (tp || '00:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }

  // 把 JS 侧的重复规则展开成未来 60 天内的具体触发时刻，交给 iOS 系统本地通知调度
  function collectSchedule(state, NLP) {
    const now = new Date();
    const horizon = now.getTime() + 60 * 86400000;
    const items = [];
    const seen = new Set();
    const reminders = Array.isArray(state && state.reminders) ? state.reminders : [];
    const notifyOn = !state || !state.settings || state.settings.notify !== false;

    reminders.forEach((r) => {
      if (r.done) return;
      const dueStr = r.snoozedUntil || r.datetime;
      const ringMode = r.ringMode || (state.settings && state.settings.ringMode) || 'basic';
      const push = (dt) => {
        const ts = dt.getTime();
        if (!isFinite(ts) || ts <= now.getTime() + 1000 || ts > horizon || items.length >= 60) return;
        const key = String(r.id) + '@' + ts;
        if (seen.has(key)) return;
        seen.add(key);
        items.push({
          id: String(r.id),
          key,
          title: r.title || '定时提醒',
          body: r.note || '',
          timestamp: ts,
          sound: notifyOn,
          urgent: ringMode === 'alert'
        });
      };

      if (!r.repeat || r.repeat === 'none') {
        if (r.lastFired !== dueStr) push(parseDateTime(dueStr));
      } else if (NLP && typeof NLP.nextOccurrence === 'function') {
        let cursor = new Date(now.getTime() - 60000);
        let tmp = Object.assign({}, r, { done: false });
        for (let i = 0; i < 60 && items.length < 60; i++) {
          const next = NLP.nextOccurrence(tmp, cursor);
          if (!next) break;
          const dt = parseDateTime(next);
          push(dt);
          cursor = new Date(dt.getTime() + 60000);
          tmp = Object.assign({}, tmp, { datetime: next });
        }
      }
    });
    return items;
  }

  function syncSchedule(state, force) {
    if (!isIOS) return;
    const now = Date.now();
    if (!force && now - lastSync < 800) return;
    lastSync = now;
    const items = collectSchedule(state, window.ChronoNLP);
    call('scheduleReminders', { items });
    const active = (state.reminders || []).filter((r) => !r.done).length;
    call('setBadge', { count: active });
  }

  window.chronoMobile = {
    isIOS,
    call,
    notify: (title, body, urgent) => call('notify', { title: title || '时序 · 定时提醒', body: body || '', urgent: !!urgent }),
    requestPermissions: () => call('requestPermissions', {}),
    syncSchedule,
    collectSchedule,
    setBadge: (count) => call('setBadge', { count }),
    exportBackup: (json, filename) => call('exportBackup', { json, filename }),
    importBackup: () => call('importBackup', {})
  };
})();
