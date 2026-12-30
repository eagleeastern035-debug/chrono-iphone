/* =========================================================
   时序 Chrono · 日历 / 记事本 / 定时提醒
   纯本地运行，数据保存于浏览器 localStorage
   ========================================================= */
(function () {
  'use strict';

  const STORAGE_KEY = 'chrono.studio.v1';
  const WEEK_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const MONTH_EN = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
  const CATEGORIES = [
    { key: 'work', label: '工作', color: 'var(--cat-work)' },
    { key: 'life', label: '生活', color: 'var(--cat-life)' },
    { key: 'study', label: '学习', color: 'var(--cat-study)' },
    { key: 'other', label: '其他', color: 'var(--cat-other)' }
  ];
  const REPEATS = {
    none: '不重复', daily: '每天', weekly: '每周', monthly: '每月',
    every_n_days: '每隔N天', weekly_days: '指定星期', monthly_nth_weekday: '每月第N个周X', yearly: '每年'
  };
  const NLP = window.ChronoNLP;
  const LUNAR = window.ChronoLunar;
  const RING = window.ChronoRingtone;

  // ---------- 工具函数 ----------
  const pad = (n) => String(n).padStart(2, '0');
  const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const fmtDateTime = (d) => `${fmtDate(d)}T${fmtTime(d)}`;
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const parseDateTime = (s) => {
    const [dp, tp] = s.split('T');
    const [y, m, d] = dp.split('-').map(Number);
    const [hh, mm] = (tp || '00:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const catColor = (key) => (CATEGORIES.find((c) => c.key === key) || CATEGORIES[3]).color;
  const catLabel = (key) => (CATEGORIES.find((c) => c.key === key) || CATEGORIES[3]).label;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const $ = (id) => document.getElementById(id);

  function defaultLocalTime(minutesAhead = 30) {
    const d = new Date(Date.now() + minutesAhead * 60000);
    d.setSeconds(0, 0);
    return fmtDateTime(d);
  }

  function seedState() {
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const dToday = fmtDate(today);
    const dTomorrow = fmtDate(tomorrow);
    return {
      theme: 'cyber',
      events: [
        { id: uid(), title: '整理本周学习计划', date: dToday, time: '09:30', category: 'study', note: '按优先级列出 3 件最重要的事', done: false },
        { id: uid(), title: '傍晚散步 30 分钟', date: dToday, time: '18:30', category: 'life', note: '放松一下，顺便想想晚饭吃什么', done: false },
        { id: uid(), title: '项目进度同步', date: dTomorrow, time: '14:00', category: 'work', note: '', done: false }
      ],
      notes: [
        {
          id: uid(), title: '欢迎使用「时序」', tag: '使用说明', pinned: true,
          body: '这里是一个安静的本地工作台，所有数据都保存在你自己的电脑里，不上传、不联网。\n\n· 日历：安排每天的事项，按颜色区分分类\n· 记事本：随手记录，输入即自动保存，可搜索和打标签\n· 定时提醒：设定到点提醒，支持重复、稍后 5 分钟与桌面通知\n\n左侧可随时在「科技未来」与「舒缓自然」之间切换风格。\n用着不顺手的地方，随时告诉我改～',
          createdAt: Date.now(), updatedAt: Date.now()
        },
        {
          id: uid(), title: '灵感速记', tag: '灵感', pinned: false,
          body: '把突然冒出来的想法先放在这里，之后再慢慢整理。',
          createdAt: Date.now() - 86400000, updatedAt: Date.now() - 86400000
        }
      ],
      reminders: [
        { id: uid(), title: '起来活动一下，喝杯水', datetime: defaultLocalTime(25), repeat: 'none', priority: 'normal', note: '久坐记得起身舒展肩颈', done: false, snoozedUntil: null, lastFired: null, createdAt: Date.now() },
        { id: uid(), title: '查看今日待办', datetime: `${dTomorrow}T09:00`, repeat: 'none', priority: 'normal', note: '', done: false, snoozedUntil: null, lastFired: null, createdAt: Date.now() }
      ],
      marks: {},
      settings: defaultSettings()
    };
  }

  function defaultSettings() {
    return {
      sound: true, notify: true, notifyMigrated: true,
      showRemindersOnCal: true,
      ringMode: 'basic', ringtone: 'chime',
      customRingName: '', customRingData: '', ringVolume: 0.8,
      autoCleanDone: true, lastAutoCleanWeek: null
    };
  }

  // 旧版本默认关闭桌面通知，升级时自动为老数据开启一次（用户之后手动开关会被记住）
  function normalizeSettings(rawSettings) {
    const s = Object.assign(defaultSettings(), rawSettings || {});
    if (!s.notifyMigrated) {
      s.notify = true;
      s.notifyMigrated = true;
    }
    if (s.ringMode !== 'alert') s.ringMode = 'basic';
    const validTones = (RING && RING.TONES || []).map((t) => t.id);
    if (validTones.length && validTones.indexOf(s.ringtone) < 0) s.ringtone = 'chime';
    if (s.ringtone === 'custom' && !s.customRingData) s.ringtone = 'chime';
    s.ringVolume = clamp(Number(s.ringVolume == null ? 0.8 : s.ringVolume), 0, 1);
    s.autoCleanDone = s.autoCleanDone !== false;
    s.lastAutoCleanWeek = typeof s.lastAutoCleanWeek === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.lastAutoCleanWeek)
      ? s.lastAutoCleanWeek : null;
    return s;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return seedState();
      const parsed = JSON.parse(raw);
      return {
        theme: parsed.theme === 'nature' ? 'nature' : 'cyber',
        events: Array.isArray(parsed.events) ? parsed.events : [],
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
        marks: parsed.marks && typeof parsed.marks === 'object' && !Array.isArray(parsed.marks) ? parsed.marks : {},
        settings: normalizeSettings(parsed.settings)
      };
    } catch (e) {
      console.warn('数据读取失败，使用初始数据', e);
      return seedState();
    }
  }

  let state = loadState();
  const ui = {
    view: 'calendar',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selectedDate: fmtDate(new Date()),
    activeNoteId: state.notes.length ? state.notes[0].id : null,
    noteSearch: '',
    noteTag: '',
    remFilter: 'active',
    nlpShowOnCal: true,
    nlpRingMode: 'basic',
    alarmQueue: [],
    alarmCurrent: null,
    alarmMuted: false
  };
  ui.nlpShowOnCal = state.settings.showRemindersOnCal !== false;
  ui.nlpRingMode = state.settings.ringMode || 'basic';

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
    catch (e) { toast('保存失败：本地存储空间不足或被禁用'); }
    if (window.chronoMobile && window.chronoMobile.isIOS) window.chronoMobile.syncSchedule(state);
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    $('toast-stack').appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, 2600);
  }

  // ---------- 已完成提醒清理 ----------
  // 以每周周一为自然周起点，避免跨年周标号问题
  function weekKey(d) {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    t.setDate(t.getDate() - ((t.getDay() + 6) % 7));
    return fmtDate(t);
  }
  const doneReminderCount = () => state.reminders.filter((r) => r.done).length;

  function purgeDoneReminders() {
    const count = doneReminderCount();
    if (!count) return 0;
    state.reminders = state.reminders.filter((r) => !r.done);
    saveState();
    renderAll();
    return count;
  }

  function askClearDoneReminders() {
    const count = doneReminderCount();
    if (!count) { toast('目前没有已完成的提醒'); return; }
    confirmModal('清理已完成提醒', `将移除 ${count} 条已完成的定时提醒；进行中/定期提醒、日程与笔记均不受影响。确定清理吗？`, () => {
      const n = purgeDoneReminders();
      toast(`已清理 ${n} 条已完成提醒`);
    }, '确认清理');
  }

  function renderNotifyToggle() {
    const btn = $('btn-notify-perm');
    if (!btn) return;
    const on = !!state.settings.notify;
    btn.classList.toggle('notify-on', on);
    btn.textContent = on ? '✓ 桌面通知已开启' : '开启桌面通知';
    btn.title = on ? '点击关闭桌面通知' : '点击开启桌面通知';
    btn.setAttribute('aria-pressed', String(on));
  }

  function autoCleanDoneIfDue() {
    if (!state.settings.autoCleanDone) return;
    const wk = weekKey(new Date());
    if (state.settings.lastAutoCleanWeek === wk) return;
    const firstRun = !state.settings.lastAutoCleanWeek;
    state.settings.lastAutoCleanWeek = wk;
    saveState();
    // 首次启用只建立本周基线，不静默删除用户已有的历史完成记录
    if (firstRun) return;
    const n = purgeDoneReminders();
    if (n) toast(`每周自动清理：已移除 ${n} 条已完成提醒`);
  }

  // ---------- 主题 ----------
  const ICON_CYBER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5v2M12 19.5v2M4.5 12h-2M21.5 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M18.4 5.6l1.4-1.4M4.2 19.8l1.4-1.4"/><rect x="7.5" y="7.5" width="9" height="9" rx="2"/><path d="M10.5 12h3"/></svg>';
  const ICON_NATURE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4c-8 0-14 4.5-14 11a5 5 0 0 0 5 5c6.5 0 9-6 9-16Z"/><path d="M6 20c2.5-4 6-7 11-9.5"/></svg>';

  function applyTheme(theme, silent) {
    state.theme = theme;
    document.documentElement.dataset.theme = theme;
    $('app').dataset.theme = theme;
    document.querySelectorAll('[data-theme-btn]').forEach((b) => b.classList.toggle('active', b.dataset.themeBtn === theme));
    const nextIsNature = theme !== 'nature';
    $('theme-quick-icon').innerHTML = nextIsNature ? ICON_NATURE : ICON_CYBER;
    $('theme-quick-label').textContent = nextIsNature ? '舒缓自然' : '科技未来';
    saveState();
    if (!silent) toast(theme === 'cyber' ? '已切换至「科技未来」' : '已切换至「舒缓自然」');
  }

  // ---------- 导航 ----------
  const VIEW_META = {
    calendar: { eyebrow: 'SCHEDULE · 日历', title: '日历', add: '新建日程' },
    notes: { eyebrow: 'NOTES · 记事本', title: '记事本', add: '新建笔记' },
    reminders: { eyebrow: 'REMINDERS · 定时提醒', title: '定时提醒', add: '新建提醒' }
  };
  function switchView(view) {
    ui.view = view;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $('view-eyebrow').textContent = VIEW_META[view].eyebrow;
    $('view-title').textContent = VIEW_META[view].title;
    $('quick-add-label').textContent = VIEW_META[view].add;
    if (view === 'notes') renderNotes();
    if (view === 'reminders') renderReminders();
    if (view === 'calendar') renderCalendar();
  }

  // ---------- 弹窗 ----------
  function openModal(title, bodyHtml, footHtml) {
    $('modal-title').textContent = title;
    $('modal-body').innerHTML = bodyHtml;
    $('modal-foot').innerHTML = footHtml;
    $('modal-backdrop').classList.add('open');
    $('modal-backdrop').setAttribute('aria-hidden', 'false');
    const first = $('modal-body').querySelector('input, textarea, select');
    if (first) setTimeout(() => first.focus(), 60);
  }
  function closeModal() {
    $('modal-backdrop').classList.remove('open');
    $('modal-backdrop').setAttribute('aria-hidden', 'true');
    $('modal').classList.remove('wide');
  }
  function confirmModal(title, message, onConfirm, confirmText = '确认删除') {
    openModal(title, `<p style="font-size:13.5px;color:var(--text-muted);line-height:1.7;">${esc(message)}</p>`,
      `<button class="ghost-btn" id="cf-cancel" type="button">取消</button>
       <button class="primary-btn" id="cf-ok" type="button" style="background:var(--danger);color:#fff;box-shadow:none;">${esc(confirmText)}</button>`);
    $('cf-cancel').onclick = closeModal;
    $('cf-ok').onclick = () => { closeModal(); onConfirm(); };
  }

  // ---------- 日历 ----------
  // 定时提醒（含周期规则）按开关同步显示在日历上
  function calendarRemindersOn(y, m, d) {
    if (!state.settings.showRemindersOnCal || !NLP) return [];
    const ds = `${y}-${pad(m)}-${pad(d)}`;
    return state.reminders.filter((r) => {
      if (r.done || r.showOnCal === false) return false;
      if (r.repeat && r.repeat !== 'none') return NLP.occursOn(r, y, m, d);
      return fmtDate(parseDateTime(dueTimeOf(r))) === ds;
    });
  }

  function dayItems(y, m, d, ds) {
    const evs = state.events.filter((e) => e.date === ds)
      .map((e) => Object.assign({ kind: 'event', sortTime: e.time || '' }, e));
    const rems = calendarRemindersOn(y, m, d).map((r) => ({
      kind: 'reminder', id: r.id, title: r.title,
      time: fmtTime(parseDateTime(dueTimeOf(r))),
      repeat: r.repeat, priority: r.priority, note: r.note,
      repeatLabel: NLP ? NLP.repeatLabel(r) : (REPEATS[r.repeat] || '定期'),
      ringMode: r.ringMode || state.settings.ringMode || 'basic',
      done: false, sortTime: fmtTime(parseDateTime(dueTimeOf(r)))
    }));
    return evs.concat(rems).sort((a, b) => a.sortTime.localeCompare(b.sortTime));
  }

  function renderCalendar() {
    const y = ui.calYear, m = ui.calMonth;
    $('cal-month-title').textContent = `${y}年 ${m + 1}月`;
    $('cal-month-en').textContent = `${MONTH_EN[m]} ${y}`;
    $('chk-cal-rem').checked = state.settings.showRemindersOnCal !== false;

    const first = new Date(y, m, 1);
    // 周一为一周起点
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(y, m, 1 - offset);
    const todayStr = fmtDate(new Date());

    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const rows = Math.max(5, Math.ceil((offset + daysInMonth) / 7));
    let html = '';
    for (let i = 0; i < rows * 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const ds = fmtDate(d);
      const remOnDay = calendarRemindersOn(d.getFullYear(), d.getMonth() + 1, d.getDate());
      const items = dayItems(d.getFullYear(), d.getMonth() + 1, d.getDate(), ds);
      const mark = state.marks[ds];
      const isRecurring = remOnDay.some((r) => r.repeat && r.repeat !== 'none');
      const cls = ['cal-cell'];
      if (d.getMonth() !== m) cls.push('outside');
      if (ds === todayStr) cls.push('today');
      if (ds === ui.selectedDate) cls.push('selected');
      if (isRecurring) cls.push('recurring-day');
      const lunarInfo = LUNAR ? LUNAR.info(d.getFullYear(), d.getMonth() + 1, d.getDate()) : null;
      const labelHtml = lunarInfo ? `<div class="cal-daylabel ${lunarInfo.labelType}" title="${esc(lunarInfo.details.join(' · '))}">${esc(lunarInfo.shortLabel)}</div>` : '';
      const markHtml = mark ? `<div class="cal-mark-chip mark-${esc(mark.kind || 'gold')}" title="${esc(mark.text)}">${esc(mark.text)}</div>` : '';
      const maxChips = mark ? 1 : 2;
      const chips = items.slice(0, maxChips).map((it) => it.kind === 'reminder'
        ? `<div class="cal-event-chip reminder-chip" title="定时提醒 · ${esc(it.title)}">${esc(it.time + ' ' + it.title)}</div>`
        : `<div class="cal-event-chip" style="--chip-color:${catColor(it.category)}">${esc(it.time ? it.time + ' ' : '')}${esc(it.title)}</div>`).join('');
      const more = items.length > maxChips ? `<div class="cal-more">+${items.length - maxChips} 项</div>` : '';
      html += `<div class="${cls.join(' ')}" data-date="${ds}">
        <div class="cal-daynum"><span>${d.getDate()}</span>${ds === todayStr ? '<span class="today-mark">今天</span>' : ''}</div>
        ${labelHtml}
        <div class="cal-events">${markHtml}${chips}${more}</div>
      </div>`;
    }
    $('cal-grid').innerHTML = html;
    $('cal-grid').querySelectorAll('.cal-cell').forEach((cell) => {
      cell.onclick = () => { ui.selectedDate = cell.dataset.date; renderCalendar(); };
      cell.ondblclick = () => openEventModal(null, ui.selectedDate);
    });
    renderDayDetail();
  }

  function renderDayDetail() {
    const ds = ui.selectedDate;
    const d = parseDate(ds);
    $('day-weekday').textContent = WEEK_CN[d.getDay()] + (ds === fmtDate(new Date()) ? ' · 今天' : '');
    $('day-title').textContent = `${d.getMonth() + 1}月${d.getDate()}日`;

    const info = LUNAR ? LUNAR.info(d.getFullYear(), d.getMonth() + 1, d.getDate()) : null;
    const tags = [];
    if (info && info.lunar) tags.push(`<span class="lunar-tag">农历 ${esc(info.lunar.text)}</span>`);
    if (info && info.term) tags.push(`<span class="lunar-tag term">节气 · ${esc(info.term)}</span>`);
    if (info) info.festivals.forEach((f) => tags.push(`<span class="lunar-tag festival">${esc(f)}</span>`));
    const remOnDay = calendarRemindersOn(d.getFullYear(), d.getMonth() + 1, d.getDate());
    const recCount = remOnDay.filter((r) => r.repeat && r.repeat !== 'none').length;
    if (recCount) tags.push(`<span class="lunar-tag">定期提醒日 · ${recCount} 项</span>`);
    $('day-lunar').innerHTML = tags.join('');

    const mark = state.marks[ds];
    $('day-marks').innerHTML = mark ? `<div class="mark-card mark-${esc(mark.kind || 'gold')}">
      <span class="mark-card-text">${esc(mark.text)}</span>
      <span class="mark-card-actions">
        <button class="mini-action" data-mark-act="edit" type="button">编辑</button>
        <button class="mini-action del" data-mark-act="del" type="button">删除</button>
      </span>
    </div>` : '';
    $('day-marks').querySelectorAll('[data-mark-act]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.markAct === 'edit') openMarkModal(ds, mark);
        else confirmModal('删除日子标注', `确定删除「${mark.text}」吗？`, () => {
          delete state.marks[ds]; saveState(); renderCalendar(); toast('标注已删除');
        }, '确认删除');
      };
    });

    const items = dayItems(d.getFullYear(), d.getMonth() + 1, d.getDate(), ds);
    const remCount = items.filter((x) => x.kind === 'reminder').length;
    $('day-summary').textContent = items.length
      ? `共 ${items.length} 项安排${remCount ? `（含 ${remCount} 项定时提醒）` : ''} · 已完成 ${items.filter((x) => x.kind === 'event' && x.done).length} 项`
      : '这一天暂无安排，点右上角 ＋ 添加';

    if (!items.length) {
      $('day-list').innerHTML = `<div class="empty-state">
        <div class="empty-icon"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><rect x="10" y="14" width="44" height="40" rx="5"/><path d="M20 8v10M44 8v10M10 26h44M22 36h20M22 44h12"/></svg></div>
        <div class="empty-title">留白的一天</div><div class="empty-sub">双击日历格子或点 ＋ 添加日程</div></div>`;
      return;
    }
    $('day-list').innerHTML = items.map((it) => {
      if (it.kind === 'reminder') {
        return `<div class="event-card reminder-event" style="--chip-color:var(--reminder-chip-border)">
          <div class="event-top"><span class="event-time">${esc(it.time)}</span><span class="rem-badge">◷ 定时提醒${it.repeat && it.repeat !== 'none' ? ' · ' + esc(it.repeatLabel) : ''}</span></div>
          <div class="event-title">${esc(it.title)}</div>
          ${it.note ? `<div class="event-note">${esc(it.note)}</div>` : ''}
          <div class="event-actions">
            ${!it.repeat || it.repeat === 'none' ? `<button class="mini-action" data-ract="toggle" data-id="${it.id}" type="button">完成</button>` : ''}
            <button class="mini-action" data-ract="edit" data-id="${it.id}" type="button">编辑提醒</button>
            <button class="mini-action del" data-ract="del" data-id="${it.id}" type="button">删除</button>
          </div>
        </div>`;
      }
      return `<div class="event-card ${it.done ? 'done' : ''}" style="--chip-color:${catColor(it.category)}">
        <div class="event-top"><span class="event-time">${esc(it.time || '全天')}</span><span class="rem-badge">${esc(catLabel(it.category))}</span></div>
        <div class="event-title">${esc(it.title)}</div>
        ${it.note ? `<div class="event-note">${esc(it.note)}</div>` : ''}
        <div class="event-actions">
          <button class="mini-action" data-act="toggle" data-id="${it.id}" type="button">${it.done ? '标为未完成' : '完成'}</button>
          <button class="mini-action" data-act="edit" data-id="${it.id}" type="button">编辑</button>
          <button class="mini-action del" data-act="del" data-id="${it.id}" type="button">删除</button>
        </div>
      </div>`;
    }).join('');

    $('day-list').querySelectorAll('[data-act]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.id, act = btn.dataset.act;
        const e = state.events.find((x) => x.id === id);
        if (!e) return;
        if (act === 'toggle') { e.done = !e.done; saveState(); renderCalendar(); }
        if (act === 'edit') openEventModal(e);
        if (act === 'del') confirmModal('删除日程', `确定删除「${e.title}」吗？`, () => {
          state.events = state.events.filter((x) => x.id !== id); saveState(); renderCalendar(); toast('日程已删除');
        });
      };
    });
    $('day-list').querySelectorAll('[data-ract]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.id, act = btn.dataset.ract;
        const r = state.reminders.find((x) => x.id === id);
        if (!r) return;
        if (act === 'toggle') { r.done = !r.done; saveState(); renderAll(); }
        if (act === 'edit') openReminderModal(r);
        if (act === 'del') confirmModal('删除提醒', `确定删除「${r.title}」吗？`, () => {
          state.reminders = state.reminders.filter((x) => x.id !== id); saveState(); renderAll(); toast('提醒已删除');
        });
      };
    });
  }

  function openEventModal(event, datePref) {
    const e = event || { title: '', date: datePref || ui.selectedDate, time: '', category: 'work', note: '', done: false };
    const isEdit = !!event;
    const body = `
      <div class="form-field"><label for="ev-title">日程标题</label><input class="input-control" id="ev-title" type="text" maxlength="100" placeholder="要做什么？" value="${esc(e.title)}"></div>
      <div class="form-row">
        <div class="form-field"><label for="ev-date">日期</label><input class="input-control" id="ev-date" type="date" value="${esc(e.date)}"></div>
        <div class="form-field"><label for="ev-time">时间（可留空为全天）</label><input class="input-control" id="ev-time" type="time" value="${esc(e.time || '')}"></div>
      </div>
      <div class="form-field"><label>分类</label><div class="choice-row" id="ev-cats">
        ${CATEGORIES.map((c) => `<button class="choice-chip ${e.category === c.key ? 'active' : ''}" data-cat="${c.key}" type="button">${c.label}</button>`).join('')}
      </div></div>
      <div class="form-field"><label for="ev-note">备注</label><textarea class="input-control" id="ev-note" placeholder="可选，补充一些细节...">${esc(e.note || '')}</textarea></div>`;
    const foot = `<button class="ghost-btn" id="ev-cancel" type="button">取消</button><button class="primary-btn" id="ev-save" type="button">${isEdit ? '保存修改' : '添加日程'}</button>`;
    openModal(isEdit ? '编辑日程' : '新建日程', body, foot);

    let cat = e.category;
    $('ev-cats').querySelectorAll('.choice-chip').forEach((b) => {
      b.onclick = () => { cat = b.dataset.cat; $('ev-cats').querySelectorAll('.choice-chip').forEach((x) => x.classList.toggle('active', x === b)); };
    });
    $('ev-cancel').onclick = closeModal;
    $('ev-save').onclick = () => {
      const title = $('ev-title').value.trim();
      const date = $('ev-date').value;
      if (!title) { toast('请填写日程标题'); $('ev-title').focus(); return; }
      if (!date) { toast('请选择日期'); return; }
      const payload = { title, date, time: $('ev-time').value, category: cat, note: $('ev-note').value.trim() };
      if (isEdit) Object.assign(e, payload);
      else state.events.push(Object.assign({ id: uid(), done: false }, payload));
      saveState();
      ui.selectedDate = date;
      const d = parseDate(date);
      ui.calYear = d.getFullYear(); ui.calMonth = d.getMonth();
      closeModal(); renderCalendar(); toast(isEdit ? '日程已更新' : '日程已添加');
    };
    $('ev-title').onkeydown = (ev) => { if (ev.key === 'Enter') $('ev-save').click(); };
  }

  // 只标注这一天是什么日子，不生成提醒
  function openMarkModal(date, existing) {
    const d = parseDate(date);
    const info = LUNAR ? LUNAR.info(d.getFullYear(), d.getMonth() + 1, d.getDate()) : null;
    const body = `
      ${info && info.details.length ? `<div class="form-field"><label>这一天</label><div class="day-lunar" style="border:none;padding:0;">${info.details.map((x) => `<span class="lunar-tag">${esc(x)}</span>`).join('')}</div></div>` : ''}
      <div class="form-field"><label for="mk-text">日子标注（只标记，不到点提醒）</label>
        <input class="input-control" id="mk-text" type="text" maxlength="60" placeholder="例如：结婚纪念日 / 预约看牙 / 缴费截止日" value="${esc(existing ? existing.text : '')}"></div>
      <div class="form-field"><label>标注颜色</label><div class="choice-row" id="mk-kinds">
        <button class="choice-chip ${!existing || existing.kind === 'gold' ? 'active' : ''}" data-kind="gold" type="button">纪念金</button>
        <button class="choice-chip ${existing && existing.kind === 'blue' ? 'active' : ''}" data-kind="blue" type="button">静谧蓝</button>
        <button class="choice-chip ${existing && existing.kind === 'green' ? 'active' : ''}" data-kind="green" type="button">苔绿</button>
      </div></div>`;
    const foot = `${existing ? '<button class="ghost-btn" id="mk-del" type="button" style="margin-right:auto;color:var(--danger);">删除标注</button>' : ''}
      <button class="ghost-btn" id="mk-cancel" type="button">取消</button>
      <button class="primary-btn" id="mk-save" type="button">${existing ? '保存修改' : '添加标注'}</button>`;
    openModal(existing ? '编辑日子标注' : '标注这一天', body, foot);
    let kind = existing ? (existing.kind || 'gold') : 'gold';
    $('mk-kinds').querySelectorAll('.choice-chip').forEach((b) => {
      b.onclick = () => { kind = b.dataset.kind; $('mk-kinds').querySelectorAll('.choice-chip').forEach((x) => x.classList.toggle('active', x === b)); };
    });
    $('mk-cancel').onclick = closeModal;
    if (existing) $('mk-del').onclick = () => {
      delete state.marks[date]; saveState(); closeModal(); renderCalendar(); toast('标注已删除');
    };
    $('mk-save').onclick = () => {
      const text = $('mk-text').value.trim();
      if (!text) { toast('请输入标注内容'); $('mk-text').focus(); return; }
      state.marks[date] = { text, kind };
      saveState(); closeModal(); renderCalendar(); toast(existing ? '标注已更新' : '已标注这一天');
    };
    $('mk-text').onkeydown = (ev) => { if (ev.key === 'Enter') $('mk-save').click(); };
  }

  // ---------- 记事本 ----------
  let noteSaveTimer = null;
  function sortedNotes() {
    return state.notes.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  function renderNotes() {
    renderNotesList();
    renderNoteEditor();
    $('nav-notes-count').textContent = state.notes.length;
  }

  function renderNotesList() {
    const q = ui.noteSearch.trim().toLowerCase();
    const list = sortedNotes().filter((n) => {
      if (ui.noteTag && (n.tag || '') !== ui.noteTag) return false;
      if (!q) return true;
      return (n.title || '').toLowerCase().includes(q) || (n.body || '').toLowerCase().includes(q) || (n.tag || '').toLowerCase().includes(q);
    });
    const tags = [...new Set(state.notes.map((n) => (n.tag || '').trim()).filter(Boolean))];
    $('note-tags').innerHTML = tags.length ? `<button class="tag-pill ${ui.noteTag === '' ? 'active' : ''}" data-tag="" type="button">全部</button>` +
      tags.map((t) => `<button class="tag-pill ${ui.noteTag === t ? 'active' : ''}" data-tag="${esc(t)}" type="button">${esc(t)}</button>`).join('') : '';
    $('note-tags').querySelectorAll('.tag-pill').forEach((b) => {
      b.onclick = () => { ui.noteTag = b.dataset.tag; renderNotes(); };
    });

    if (!list.length) {
      $('notes-list').innerHTML = `<div class="empty-state" style="padding:22px 8px;"><div class="empty-title">${state.notes.length ? '没有匹配的笔记' : '还没有笔记'}</div><div class="empty-sub">点右上角 ＋ 新建一篇</div></div>`;
    } else {
      $('notes-list').innerHTML = list.map((n) => {
        const preview = (n.body || '').replace(/\s+/g, ' ').trim().slice(0, 46) || '空白笔记';
        const dt = new Date(n.updatedAt || Date.now());
        return `<div class="note-item ${n.id === ui.activeNoteId ? 'active' : ''}" data-id="${n.id}">
          <div class="note-item-head">${n.pinned ? '<span class="pin-mark">置顶</span>' : ''}<span class="note-item-title">${esc(n.title || '无标题笔记')}</span></div>
          <div class="note-item-preview">${esc(preview)}</div>
          <div class="note-item-foot">${n.tag ? `<span class="note-item-tag">${esc(n.tag)}</span>` : '<span></span>'}<span class="note-item-date">${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}</span></div>
        </div>`;
      }).join('');
      $('notes-list').querySelectorAll('.note-item').forEach((item) => {
        item.onclick = () => { flushNoteSave(); ui.activeNoteId = item.dataset.id; renderNotes(); };
      });
    }
    $('nav-notes-count').textContent = state.notes.length;
  }

  function renderNoteEditor() {
    const note = state.notes.find((n) => n.id === ui.activeNoteId);
    $('editor-empty').classList.toggle('hidden', !!note);
    $('editor-body').classList.toggle('hidden', !note);
    if (note) {
      $('note-title').value = note.title || '';
      $('note-tag').value = note.tag || '';
      $('note-body').value = note.body || '';
      $('btn-pin-note').textContent = note.pinned ? '取消置顶' : '置顶';
      const dt = new Date(note.updatedAt || Date.now());
      $('note-time').textContent = `更新于 ${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
      $('note-wordcount').textContent = `${(note.body || '').replace(/\s/g, '').length} 字`;
      $('save-state').textContent = '已保存';
    }
  }

  function flushNoteSave() {
    if (noteSaveTimer) { clearTimeout(noteSaveTimer); noteSaveTimer = null; saveState(); }
  }

  function bindNoteEditor() {
    const onInput = () => {
      const note = state.notes.find((n) => n.id === ui.activeNoteId);
      if (!note) return;
      note.title = $('note-title').value;
      note.tag = $('note-tag').value.trim();
      note.body = $('note-body').value;
      note.updatedAt = Date.now();
      $('note-wordcount').textContent = `${note.body.replace(/\s/g, '').length} 字`;
      $('save-state').textContent = '保存中...';
      if (noteSaveTimer) clearTimeout(noteSaveTimer);
      noteSaveTimer = setTimeout(() => { saveState(); $('save-state').textContent = '已保存'; renderNotesList(); }, 350);
    };
    ['note-title', 'note-tag', 'note-body'].forEach((id) => { $(id).addEventListener('input', onInput); });
  }

  function newNote() {
    flushNoteSave();
    const note = { id: uid(), title: '', tag: '', pinned: false, body: '', createdAt: Date.now(), updatedAt: Date.now() };
    state.notes.unshift(note);
    ui.activeNoteId = note.id;
    ui.noteSearch = ''; $('note-search').value = '';
    ui.noteTag = '';
    saveState(); renderNotes();
    $('note-title').focus();
    toast('已新建笔记');
  }

  // ---------- 自然语言智能识别 ----------
  let nlpParsed = null;
  let nlpTimer = null;
  function renderNlpPreview(raw) {
    const box = $('nlp-preview');
    if (!String(raw || '').trim()) { box.classList.add('hidden'); nlpParsed = null; return; }
    const p = NLP.parse(raw);
    if (!p.ok) {
      nlpParsed = null; box.classList.remove('hidden');
      box.innerHTML = `<div class="nlp-preview-error">${esc(p.reason)}</div>`;
      return;
    }
    nlpParsed = p;
    const dt = NLP.parseDateTime(p.datetime);
    const dateText = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
    box.classList.remove('hidden');
    box.innerHTML = `<div class="nlp-preview-main">
      <div class="nlp-preview-title">${esc(p.title)}</div>
      <div class="nlp-preview-meta">
        <span>首次 <b>${dateText}</b></span>
        <span>规则 <b>${esc(p.repeatLabel)}</b></span>
        ${p.priority === 'high' ? '<span>重要</span>' : ''}
        ${p.note ? `<span>备注 ${esc(p.note)}</span>` : ''}
      </div>
      <div class="form-checks-row" style="margin-top:10px;">
        <label class="form-check"><input type="checkbox" id="nlp-show-cal" ${ui.nlpShowOnCal ? 'checked' : ''}><span>同时在日历显示</span></label>
        <label class="form-check"><input type="checkbox" id="nlp-alert-ring" ${ui.nlpRingMode === 'alert' ? 'checked' : ''}><span>持续响铃提醒</span></label>
      </div>
    </div>
    <button class="primary-btn" id="nlp-create" type="button">创建提醒卡片</button>`;
    $('nlp-show-cal').onchange = (e) => { ui.nlpShowOnCal = e.target.checked; };
    $('nlp-alert-ring').onchange = (e) => { ui.nlpRingMode = e.target.checked ? 'alert' : 'basic'; };
    $('nlp-create').onclick = createNlpReminder;
  }

  function createNlpReminder() {
    if (!nlpParsed) renderNlpPreview($('nlp-input').value);
    if (!nlpParsed) return;
    const p = nlpParsed;
    const showOnCal = $('nlp-show-cal') ? $('nlp-show-cal').checked : ui.nlpShowOnCal;
    const ringMode = $('nlp-alert-ring') ? ($('nlp-alert-ring').checked ? 'alert' : 'basic') : ui.nlpRingMode;
    state.reminders.push({
      id: uid(), title: p.title, datetime: p.datetime, repeat: p.repeat,
      rule: p.rule, priority: p.priority, note: p.note,
      showOnCal, ringMode,
      done: false, snoozedUntil: null, lastFired: null, createdAt: Date.now()
    });
    saveState();
    $('nlp-input').value = '';
    renderNlpPreview('');
    renderAll();
    toast('已按识别结果创建提醒' + (showOnCal ? '，并同步显示到日历' : ''));
    checkReminders();
  }

  function bindNlp() {
    const input = $('nlp-input');
    input.addEventListener('input', () => {
      clearTimeout(nlpTimer);
      nlpTimer = setTimeout(() => renderNlpPreview(input.value), 180);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (nlpParsed) createNlpReminder(); else renderNlpPreview(input.value);
      }
    });
    $('nlp-parse-btn').onclick = () => renderNlpPreview(input.value);
    $('nlp-examples').querySelectorAll('.nlp-example').forEach((b) => {
      b.onclick = () => {
        input.value = b.dataset.text;
        renderNlpPreview(input.value);
        input.focus();
      };
    });
  }

  // ---------- 定时提醒 ----------
  function nextOccurrence(r, from) {
    return NLP ? NLP.nextOccurrence(r, from || new Date()) : null;
  }

  function dueTimeOf(r) { return r.snoozedUntil || r.datetime; }

  function countdownText(due, now) {
    let diff = Math.floor((due - now) / 1000);
    if (diff < 0) return { text: '已到期', overdue: true, label: '等待处理' };
    const days = Math.floor(diff / 86400); diff -= days * 86400;
    const hh = Math.floor(diff / 3600); diff -= hh * 3600;
    const mm = Math.floor(diff / 60); const ss = diff % 60;
    const core = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
    return { text: days > 0 ? `${days}天 ${core}` : core, overdue: false, label: days > 0 ? '后触发' : '后触发' };
  }

  function renderReminders() {
    const now = new Date();
    const active = state.reminders.filter((r) => !r.done);
    const todayStr = fmtDate(now);
    $('stat-pending').textContent = active.length;
    $('stat-today').textContent = state.reminders.filter((r) => !r.done && fmtDate(parseDateTime(dueTimeOf(r))) === todayStr).length;
    $('stat-done').textContent = state.reminders.filter((r) => r.done).length;
    const badge = $('nav-rem-count');
    badge.textContent = active.length;
    badge.classList.toggle('zero', active.length === 0);
    const doneCount = state.reminders.length - active.length;
    const clearBtn = $('btn-clear-done');
    if (clearBtn) {
      clearBtn.textContent = doneCount ? `清理已完成 (${doneCount})` : '清理已完成';
      clearBtn.disabled = !doneCount;
      clearBtn.title = doneCount ? `移除 ${doneCount} 条已完成的定时提醒` : '暂无已完成的提醒';
    }
    renderNotifyToggle();

    document.querySelectorAll('#rem-filter .seg').forEach((b) => b.classList.toggle('active', b.dataset.filter === ui.remFilter));
    const list = state.reminders.filter((r) => ui.remFilter === 'all' ? true : ui.remFilter === 'done' ? r.done : !r.done)
      .sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || dueTimeOf(a).localeCompare(dueTimeOf(b)));

    if (!list.length) {
      $('rem-list').innerHTML = `<div class="empty-state"><div class="empty-icon"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="32" cy="34" r="20"/><path d="M32 22v13l8 5M25 8h14M32 8v6"/></svg></div>
        <div class="empty-title">这里很安静</div><div class="empty-sub">点「新建提醒」，到点会准时叫你</div></div>`;
      return;
    }
    $('rem-list').innerHTML = list.map((r) => {
      const due = parseDateTime(dueTimeOf(r));
      const cd = countdownText(due, now);
      const overdue = due <= now && !r.done;
      const planned = fmtDate(due).slice(5).replace('-', '/') + ' ' + fmtTime(due);
      return `<div class="rem-card ${r.done ? 'done' : ''} ${overdue && r.priority === 'high' ? 'urgent' : ''}" data-id="${r.id}">
        <button class="rem-check" data-act="toggle" data-id="${r.id}" type="button" title="${r.done ? '重新启用' : '标记完成'}">✓</button>
        <div class="rem-main">
          <div class="rem-title">${esc(r.title)}</div>
          <div class="rem-sub">
            <span>${esc(planned)}</span>
            ${r.repeat && r.repeat !== 'none' ? `<span class="rem-badge">${esc(NLP ? NLP.repeatLabel(r) : (REPEATS[r.repeat] || '定期'))}</span>` : ''}
            ${r.priority === 'high' ? '<span class="rem-badge high">重要</span>' : ''}
            ${(r.ringMode || state.settings.ringMode) === 'alert' ? '<span class="rem-badge high">持续响铃</span>' : ''}
            ${r.showOnCal !== false && state.settings.showRemindersOnCal ? '<span class="rem-badge">日历可见</span>' : ''}
            ${r.snoozedUntil ? '<span class="rem-badge">已延后</span>' : ''}
            ${overdue ? '<span class="rem-badge high">已到期</span>' : ''}
          </div>
          ${r.note ? `<div class="rem-note">${esc(r.note)}</div>` : ''}
        </div>
        <div class="rem-countdown">
          <div class="rem-countdown-time ${cd.overdue ? 'overdue' : ''}" data-countdown-id="${r.id}">${cd.text}</div>
          <div class="rem-countdown-label">${cd.label}</div>
          <div class="rem-actions">
            ${!r.done && overdue ? `<button class="mini-action" data-act="snooze" data-id="${r.id}" type="button">延后5分钟</button>` : ''}
            <button class="mini-action" data-act="edit" data-id="${r.id}" type="button">编辑</button>
            <button class="mini-action del" data-act="del" data-id="${r.id}" type="button">删除</button>
          </div>
        </div>
      </div>`;
    }).join('');

    $('rem-list').querySelectorAll('[data-act]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.dataset.id, act = btn.dataset.act;
        const r = state.reminders.find((x) => x.id === id);
        if (!r) return;
        if (act === 'toggle') {
          r.done = !r.done;
          if (!r.done) { r.snoozedUntil = null; r.lastFired = null; if (r.repeat !== 'none') r.datetime = nextOccurrence(r, new Date()) || r.datetime; }
          saveState(); renderReminders();
        } else if (act === 'edit') openReminderModal(r);
        else if (act === 'snooze') snoozeReminder(r, 5);
        else if (act === 'del') confirmModal('删除提醒', `确定删除「${r.title}」吗？`, () => {
          state.reminders = state.reminders.filter((x) => x.id !== id); saveState(); renderReminders(); toast('提醒已删除');
        });
      };
    });
  }

  function updateCountdowns() {
    if (ui.view !== 'reminders') return;
    const now = new Date();
    $('rem-list').querySelectorAll('[data-countdown-id]').forEach((el) => {
      const r = state.reminders.find((x) => x.id === el.dataset.countdownId);
      if (!r || r.done) return;
      const cd = countdownText(parseDateTime(dueTimeOf(r)), now);
      el.textContent = cd.text;
      el.classList.toggle('overdue', cd.overdue);
    });
  }

  function applyRingConfig() {
    if (!RING) return;
    RING.setConfig({
      tone: state.settings.ringtone || 'chime',
      customData: state.settings.customRingData || '',
      volume: state.settings.ringVolume == null ? 0.8 : state.settings.ringVolume,
      theme: state.theme
    });
  }

  function playChime(opts) {
    if (!state.settings.sound || !RING) return;
    applyRingConfig();
    try { RING.playOnce(opts && opts.tone); } catch (e) { /* 音频不可用时静默忽略 */ }
  }

  function startAlarmRing(mode, tone) {
    if (!RING) return;
    if (!state.settings.sound) { RING.stop(); return; }
    applyRingConfig();
    try { RING.start({ mode: mode || 'basic', tone: tone || state.settings.ringtone }); }
    catch (e) { /* 音频不可用时静默忽略 */ }
  }

  function fireReminder(r, title, note, planned, forceNotify) {
    const ringMode = r.ringMode || state.settings.ringMode || 'basic';
    const ringTone = r.ringtone || state.settings.ringtone || 'chime';
    startAlarmRing(ringMode, ringTone);
    if (state.settings.notify || forceNotify) {
      const text = title + (note ? '\n' + note : '');
      if (window.chronoMobile && window.chronoMobile.isIOS) window.chronoMobile.notify(title, note, ringMode === 'alert');
      else if (window.chronoDesktop) window.chronoDesktop.notify('时序 · 定时提醒', text);
      else if ('Notification' in window && Notification.permission === 'granted') {
        try { new Notification('时序 · 定时提醒', { body: text }); } catch (e) {}
      }
    }
    if (window.chronoDesktop) window.chronoDesktop.alarm();
    ui.alarmQueue.push({ id: r.id, title, note, planned, ringMode });
    showNextAlarm();
  }

  function updateAlarmRingUi() {
    const alert = ui.alarmCurrent && ui.alarmCurrent.ringMode === 'alert';
    $('alarm-mute').classList.toggle('hidden', !alert);
    $('alarm-mute').textContent = ui.alarmMuted ? '恢复响铃' : '静音';
    $('alarm-status').textContent = alert
      ? (ui.alarmMuted ? '提醒模式 · 已静音，处理后停止' : '提醒模式 · 持续响铃中，处理后停止')
      : '';
  }

  function showNextAlarm() {
    if (ui.alarmCurrent || !ui.alarmQueue.length) return;
    const item = ui.alarmQueue.shift();
    ui.alarmCurrent = item;
    ui.alarmMuted = false;
    $('alarm-title').textContent = item.title;
    $('alarm-note').textContent = item.note || '';
    $('alarm-note').style.display = item.note ? '' : 'none';
    $('alarm-time').textContent = '计划时间 · ' + item.planned;
    $('alarm-backdrop').classList.add('open');
    $('alarm-backdrop').setAttribute('aria-hidden', 'false');
    updateAlarmRingUi();
  }

  function closeAlarm() {
    if (RING) RING.stop();
    $('alarm-backdrop').classList.remove('open');
    $('alarm-backdrop').setAttribute('aria-hidden', 'true');
    ui.alarmCurrent = null;
    ui.alarmMuted = false;
    showNextAlarm();
    if (ui.alarmCurrent) startAlarmRing(ui.alarmCurrent.ringMode);
    if (!ui.alarmCurrent && window.chronoDesktop) window.chronoDesktop.alarmSettled();
  }

  function snoozeReminder(r, minutes) {
    r.snoozedUntil = fmtDateTime(new Date(Date.now() + minutes * 60000));
    r.lastFired = null;
    saveState();
    if (ui.view === 'reminders') renderReminders();
    toast(`已延后 ${minutes} 分钟`);
  }

  function checkReminders() {
    const now = new Date();
    let changed = false;
    state.reminders.forEach((r) => {
      if (r.done) return;
      const dueStr = dueTimeOf(r);
      const due = parseDateTime(dueStr);
      if (due <= now && r.lastFired !== dueStr) {
        const planned = fmtDate(due).slice(5).replace('-', '/') + ' ' + fmtTime(due);
        r.lastFired = dueStr;
        changed = true;
        if (r.repeat !== 'none') {
          const next = nextOccurrence(r, now);
          if (next) { r.datetime = next; r.snoozedUntil = null; r.lastFired = null; }
        }
        fireReminder(r, r.title, r.note, planned);
      }
    });
    if (changed) { saveState(); if (ui.view === 'reminders') renderReminders(); }
  }

  function openReminderModal(rem, datePref) {
    const r = rem || { title: '', datetime: datePref ? `${datePref}T09:00` : defaultLocalTime(30), repeat: 'none', rule: {}, priority: 'normal', note: '', done: false, snoozedUntil: null, lastFired: null };
    const isEdit = !!rem;
    const rule = Object.assign({}, r.rule || {});
    const body = `
      <div class="nlp-quick-hint">想用一句话设定「每隔 N 天」「每周几」？<button class="text-btn" id="rm-goto-nlp" type="button">切换到智能识别 →</button></div>
      <div class="form-field"><label for="rm-title">提醒内容</label><input class="input-control" id="rm-title" type="text" maxlength="100" placeholder="到点要提醒你什么？" value="${esc(r.title)}"></div>
      <div class="form-field"><label for="rm-time">首次提醒时间</label><input class="input-control" id="rm-time" type="datetime-local" value="${esc(r.datetime)}"></div>
      <div class="form-field"><label>重复规则</label><div class="choice-row" id="rm-repeats">
        ${Object.entries(REPEATS).map(([k, v]) => `<button class="choice-chip ${(r.repeat || 'none') === k ? 'active' : ''}" data-repeat="${k}" type="button">${v}</button>`).join('')}
      </div></div>
      <div class="form-field hidden" id="rm-rule-extra"></div>
      <div class="form-field"><label>优先级</label><div class="choice-row" id="rm-prios">
        <button class="choice-chip ${r.priority !== 'high' ? 'active' : ''}" data-prio="normal" type="button">普通</button>
        <button class="choice-chip ${r.priority === 'high' ? 'active' : ''}" data-prio="high" type="button">重要</button>
      </div></div>
      <div class="form-field"><label for="rm-note">备注</label><textarea class="input-control" id="rm-note" placeholder="可选...">${esc(r.note || '')}</textarea></div>
      <div class="form-field"><div class="form-checks-row">
        <label class="form-check"><input type="checkbox" id="rm-show-cal" ${r.showOnCal !== false ? 'checked' : ''}><span>同时在日历显示<small>（周期日同步标出）</small></span></label>
        <label class="form-check"><input type="checkbox" id="rm-alert-ring" ${(r.ringMode || state.settings.ringMode) === 'alert' ? 'checked' : ''}><span>持续响铃提醒<small>（直到处理）</small></span></label>
      </div></div>`;
    const foot = `<button class="ghost-btn" id="rm-cancel" type="button">取消</button><button class="primary-btn" id="rm-save" type="button">${isEdit ? '保存修改' : '创建提醒'}</button>`;
    openModal(isEdit ? '编辑提醒' : '新建定时提醒', body, foot);

    let repeat = r.repeat || 'none', priority = r.priority || 'normal';
    let weekdays = Array.isArray(rule.weekdays) ? rule.weekdays.slice() : [parseDateTime(r.datetime).getDay()];
    let nth = rule.nth || 3;

    const WD_LABELS = [['日', 0], ['一', 1], ['二', 2], ['三', 3], ['四', 4], ['五', 5], ['六', 6]];
    const wdChips = () => WD_LABELS.map(([label, val]) =>
      `<button class="choice-chip ${weekdays.indexOf(val) >= 0 ? 'active' : ''}" data-wd="${val}" type="button">周${label}</button>`).join('');

    function renderRuleExtra() {
      const box = $('rm-rule-extra');
      const dt = $('rm-time').value;
      const anchor = dt ? dt.split('T')[0] : fmtDate(new Date());
      let html = '';
      if (repeat === 'every_n_days') {
        html = `<label>间隔天数与起始日</label><div class="form-row">
          <input class="input-control" id="rm-interval" type="number" min="1" max="3660" value="${rule.interval || 28}" placeholder="每隔多少天">
          <input class="input-control" id="rm-start" type="date" value="${esc(rule.startDate || anchor)}">
        </div>`;
      } else if (repeat === 'weekly_days') {
        html = `<label>选择每周哪几天</label><div class="choice-row" id="rm-wds">${wdChips()}</div>
          <div class="form-row" style="margin-top:4px;"><input class="input-control" id="rm-interval-w" type="number" min="1" max="52" value="${rule.intervalWeeks || 1}" placeholder="每隔几周（1=每周）">
          <input class="input-control" id="rm-start" type="date" value="${esc(rule.startDate || anchor)}"></div>`;
      } else if (repeat === 'monthly_nth_weekday') {
        html = `<label>每月第几个星期几</label><div class="choice-row" id="rm-nths">
          ${[1, 2, 3, 4, 5].map((n) => `<button class="choice-chip ${nth === n ? 'active' : ''}" data-nth="${n}" type="button">第 ${n} 个</button>`).join('')}
        </div><div class="choice-row" id="rm-wds" style="margin-top:6px;">${wdChips()}</div>`;
      } else if (repeat === 'monthly') {
        html = `<label>每月几号（1-31，月末自动顺延至最后一天）</label>
          <input class="input-control" id="rm-monthday" type="number" min="1" max="31" value="${rule.monthDay || (dt ? Number(dt.slice(8, 10)) : 1)}">`;
      }
      box.innerHTML = html;
      box.classList.toggle('hidden', !html);
      if ($('rm-wds')) $('rm-wds').querySelectorAll('[data-wd]').forEach((b) => {
        b.onclick = () => {
          const v = Number(b.dataset.wd);
          if (weekdays.indexOf(v) >= 0) { if (weekdays.length > 1) weekdays = weekdays.filter((x) => x !== v); }
          else weekdays.push(v);
          b.classList.toggle('active', weekdays.indexOf(v) >= 0);
        };
      });
      if ($('rm-nths')) $('rm-nths').querySelectorAll('[data-nth]').forEach((b) => {
        b.onclick = () => { nth = Number(b.dataset.nth); $('rm-nths').querySelectorAll('.choice-chip').forEach((x) => x.classList.toggle('active', x === b)); };
      });
    }

    $('rm-repeats').querySelectorAll('.choice-chip').forEach((b) => {
      b.onclick = () => {
        repeat = b.dataset.repeat;
        $('rm-repeats').querySelectorAll('.choice-chip').forEach((x) => x.classList.toggle('active', x === b));
        renderRuleExtra();
      };
    });
    $('rm-prios').querySelectorAll('.choice-chip').forEach((b) => b.onclick = () => { priority = b.dataset.prio; $('rm-prios').querySelectorAll('.choice-chip').forEach((x) => x.classList.toggle('active', x === b)); });
    $('rm-time').addEventListener('change', renderRuleExtra);
    renderRuleExtra();
    $('rm-goto-nlp').onclick = () => {
      closeModal(); switchView('reminders');
      const input = $('nlp-input');
      if (!input.value.trim()) input.value = `从${datePref || r.datetime.slice(0, 10)}开始 `;
      input.focus();
    };
    $('rm-cancel').onclick = closeModal;
    $('rm-save').onclick = () => {
      const title = $('rm-title').value.trim();
      let datetime = $('rm-time').value;
      if (!title) { toast('请填写提醒内容'); $('rm-title').focus(); return; }
      if (!datetime) { toast('请选择提醒时间'); return; }
      const anchor = datetime.split('T')[0];
      const finalRule = { startDate: anchor };
      if (repeat === 'every_n_days') finalRule.interval = clamp(Math.round(Number($('rm-interval').value) || 28), 1, 3660);
      else if (repeat === 'weekly_days') {
        finalRule.weekdays = weekdays.slice().sort((a, b) => a - b);
        finalRule.intervalWeeks = clamp(Math.round(Number($('rm-interval-w').value) || 1), 1, 52);
        if ($('rm-start') && $('rm-start').value) finalRule.startDate = $('rm-start').value;
      } else if (repeat === 'monthly_nth_weekday') {
        finalRule.nth = nth;
        finalRule.weekday = weekdays[0];
      } else if (repeat === 'monthly') {
        finalRule.monthDay = clamp(Math.round(Number($('rm-monthday').value) || 1), 1, 31);
      }
      const payload = {
        title, datetime, repeat, rule: finalRule, priority,
        note: $('rm-note').value.trim(),
        showOnCal: $('rm-show-cal').checked,
        ringMode: $('rm-alert-ring').checked ? 'alert' : 'basic',
        snoozedUntil: null, lastFired: null
      };
      if (repeat !== 'none') {
        const first = nextOccurrence(Object.assign({ done: false }, payload), new Date());
        if (first) payload.datetime = first;
      }
      if (isEdit) Object.assign(r, payload);
      else state.reminders.push(Object.assign({ id: uid(), done: false, createdAt: Date.now() }, payload));
      saveState(); closeModal(); renderAll();
      toast(repeat !== 'none' && payload.showOnCal ? '定期提醒已设置，日历已标出定期日' : (parseDateTime(datetime) <= new Date() ? '提醒时间已过，将立即触发' : '提醒已设置'));
      checkReminders();
    };
    $('rm-title').onkeydown = (ev) => { if (ev.key === 'Enter') $('rm-save').click(); };
  }

  // ---------- 设置与备份 ----------
  function applyImportedText(text) {
    try {
      const data = JSON.parse(text);
      if (!Array.isArray(data.events) || !Array.isArray(data.notes) || !Array.isArray(data.reminders)) throw new Error('格式不符');
      confirmModal('恢复数据', '这将用备份文件覆盖当前全部日程、笔记和提醒，确定继续吗？', () => {
        state = {
          theme: data.theme === 'nature' ? 'nature' : 'cyber',
          events: data.events, notes: data.notes, reminders: data.reminders,
          marks: data.marks && typeof data.marks === 'object' && !Array.isArray(data.marks) ? data.marks : {},
          settings: normalizeSettings(data.settings)
        };
        ui.activeNoteId = state.notes.length ? state.notes[0].id : null;
        saveState(); applyTheme(state.theme, true); closeModal(); renderAll(); toast('数据已恢复');
      }, '确认覆盖');
    } catch (e) { toast('备份文件格式不正确'); }
  }

  function openSettings() {
    const body = `
      <div class="settings-section">
        <div class="settings-heading">偏好设置</div>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg></div>
            <div class="setting-copy"><div class="setting-title">到点提示音</div><div class="setting-desc">提醒触发时响铃，可在下方选择音色与响铃模式</div></div>
            <button class="switch ${state.settings.sound ? 'on' : ''}" id="set-sound" type="button" aria-label="到点提示音"></button>
          </div>
          <div class="setting-row">
            <div class="setting-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14 18 8Z"/><path d="M10 19a2.2 2.2 0 0 0 4 0"/></svg></div>
            <div class="setting-copy"><div class="setting-title">桌面通知</div><div class="setting-desc">窗口隐藏到托盘后，也能收到系统通知并自动唤起提醒卡片</div></div>
            <button class="switch ${state.settings.notify ? 'on' : ''}" id="set-notify" type="button" aria-label="桌面通知"></button>
          </div>
          <div class="setting-row">
            <div class="setting-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/><circle cx="17.5" cy="16.5" r="2.5"/></svg></div>
            <div class="setting-copy"><div class="setting-title">日历显示定时提醒</div><div class="setting-desc">把一次性与周期性提醒同步显示在月历和当日详情中</div></div>
            <button class="switch ${state.settings.showRemindersOnCal !== false ? 'on' : ''}" id="set-cal-rem" type="button" aria-label="日历显示定时提醒"></button>
          </div>
          <div class="setting-row">
            <div class="setting-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/></svg></div>
            <div class="setting-copy"><div class="setting-title">清理已完成提醒</div><div class="setting-desc">${doneReminderCount() ? `当前有 ${doneReminderCount()} 条已完成提醒，清理后不影响进行中、定期提醒与日程笔记` : '当前没有已完成的提醒'}</div></div>
            <button class="ghost-btn" id="set-clear-done" type="button" ${doneReminderCount() ? '' : 'disabled'}>立即清理</button>
          </div>
          <div class="setting-row">
            <div class="setting-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/><path d="m9 15 2 2 4-4"/></svg></div>
            <div class="setting-copy"><div class="setting-title">每周自动清理</div><div class="setting-desc">每周一自动移除已完成的提醒；首次开启从下周执行${state.settings.lastAutoCleanWeek ? `，本周已检查（${esc(state.settings.lastAutoCleanWeek)} 所在周）` : ''}</div></div>
            <button class="switch ${state.settings.autoCleanDone ? 'on' : ''}" id="set-auto-clean" type="button" aria-label="每周自动清理"></button>
          </div>
          <div class="setting-row">
            <div class="setting-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v2M5.6 5.6l1.4 1.4M18.4 5.6 17 7M3 12h2M19 12h2"/><path d="M8.5 16.5a3.5 3.5 0 0 1 7 0v1h-7v-1Z"/><path d="M10.5 20a1.6 1.6 0 0 0 3 0"/></svg></div>
            <div class="setting-copy"><div class="setting-title">提醒自检</div><div class="setting-desc">立即发送一条测试提醒，确认桌面弹窗与系统通知正常</div></div>
            <button class="ghost-btn" id="set-test-notify" type="button">发送测试提醒</button>
          </div>
        </div>
      </div>
      <div class="settings-section">
        <div class="settings-heading">响铃设置</div>
        <div class="ring-card">
          <div class="ring-line">
            <div class="ring-label">响铃模式<small>也可在单条提醒里单独指定</small></div>
            <div class="ring-modes" id="ring-modes">
              <button class="ring-mode-btn ${state.settings.ringMode !== 'alert' ? 'active' : ''}" data-mode="basic" type="button"><b>基本模式</b><small>响一次即停</small></button>
              <button class="ring-mode-btn ${state.settings.ringMode === 'alert' ? 'active' : ''}" data-mode="alert" type="button"><b>提醒模式</b><small>持续响铃直到处理</small></button>
            </div>
          </div>
          <div class="ring-line">
            <div class="ring-label">铃声音乐<small>${state.settings.ringtone === 'custom' ? '自定义：' + esc(state.settings.customRingName || '本地音频') : '内置合成音色，可试听或导入本地音频'}</small></div>
            <div class="ring-tones" id="ring-tones">
              ${(RING ? RING.TONES : []).map((t) => `<button class="ring-tone-btn ${state.settings.ringtone === t.id ? 'active' : ''}" data-tone="${t.id}" type="button" title="${esc(t.desc)}">${esc(t.label)}</button>`).join('')}
            </div>
          </div>
          <div class="ring-tools">
            <button class="ghost-btn small" id="ring-preview" type="button">试听铃声</button>
            <button class="ghost-btn small" id="ring-import" type="button">导入本地音频…</button>
            <button class="ghost-btn small" id="ring-remove-custom" type="button" style="${state.settings.customRingData ? '' : 'display:none;'}">移除自定义</button>
            <div class="ring-volume"><span style="font-size:11.5px;color:var(--text-muted);">音量</span><input type="range" id="ring-vol" min="0" max="100" value="${Math.round((state.settings.ringVolume == null ? 0.8 : state.settings.ringVolume) * 100)}"><span id="ring-vol-val">${Math.round((state.settings.ringVolume == null ? 0.8 : state.settings.ringVolume) * 100)}%</span></div>
            <input type="file" id="ring-file" accept="audio/*" class="hidden">
          </div>
        </div>
      </div>
      <div class="settings-section">
        <div class="settings-heading">数据备份</div>
        <div class="backup-card">
          <div class="data-summary">
            <span class="data-pill">日程 <strong>${state.events.length}</strong></span>
            <span class="data-pill">笔记 <strong>${state.notes.length}</strong></span>
            <span class="data-pill">提醒 <strong>${state.reminders.length}</strong></span>
          </div>
          <div class="backup-actions">
            <button class="backup-btn" id="set-export" type="button"><b>导出 JSON 备份</b><small>保存一份文件到本机</small></button>
            <button class="backup-btn" id="set-import" type="button"><b>从 JSON 恢复</b><small>用备份覆盖当前数据</small></button>
            <input type="file" id="set-file" accept="application/json,.json" class="hidden">
          </div>
          <div class="settings-tip">${window.chronoDesktop ? '最小化收进任务栏，点右上角关闭（×）才隐藏到托盘；再次双击程序即可唤起窗口，托盘图标右键可退出。后台运行时到点提醒不会中断。<br>' : ''}所有内容仅保存在本机，不联网、不上传。换电脑或清理数据前，建议先导出备份。</div>
        </div>
      </div>
      <div class="settings-about"><span>时序 Chrono · 本地离线运行</span><b>v1.5.2</b></div>`;
    openModal('设置与数据备份', body, `<button class="primary-btn" id="set-done" type="button">完成</button>`);
    $('modal').classList.add('wide');
    $('set-done').onclick = closeModal;
    $('set-sound').onclick = () => {
      state.settings.sound = !state.settings.sound;
      $('set-sound').classList.toggle('on', state.settings.sound);
      saveState(); if (state.settings.sound) playChime();
    };
    $('set-cal-rem').onclick = () => {
      state.settings.showRemindersOnCal = state.settings.showRemindersOnCal === false;
      $('set-cal-rem').classList.toggle('on', state.settings.showRemindersOnCal !== false);
      ui.nlpShowOnCal = state.settings.showRemindersOnCal !== false;
      saveState(); renderCalendar();
      toast(state.settings.showRemindersOnCal !== false ? '定时提醒已在日历显示' : '日历已隐藏定时提醒');
    };
    $('ring-modes').querySelectorAll('[data-mode]').forEach((b) => {
      b.onclick = () => {
        state.settings.ringMode = b.dataset.mode;
        ui.nlpRingMode = b.dataset.mode;
        $('ring-modes').querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('active', x === b));
        saveState();
        toast(state.settings.ringMode === 'alert' ? '默认响铃：提醒模式（持续响铃）' : '默认响铃：基本模式（响一次）');
      };
    });
    $('ring-tones').querySelectorAll('[data-tone]').forEach((b) => {
      b.onclick = () => {
        const tone = b.dataset.tone;
        if (tone === 'custom' && !state.settings.customRingData) {
          $('ring-file').click(); return;
        }
        state.settings.ringtone = tone;
        $('ring-tones').querySelectorAll('[data-tone]').forEach((x) => x.classList.toggle('active', x === b));
        saveState(); playChime({ tone });
        const desc = $('ring-tones').closest('.ring-line').querySelector('.ring-label small');
        if (desc) desc.textContent = tone === 'custom'
          ? '自定义：' + (state.settings.customRingName || '本地音频')
          : (RING && RING.TONES.find((t) => t.id === tone) || {}).desc || '内置合成音色';
      };
    });
    $('ring-preview').onclick = () => {
      if (!state.settings.sound) { toast('提示音开关当前为关闭'); return; }
      playChime();
    };
    $('ring-import').onclick = () => $('ring-file').click();
    $('ring-file').onchange = (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      if (file.size > 1500 * 1024) { toast('音频文件请小于 1.5 MB'); return; }
      const reader = new FileReader();
      reader.onload = () => {
        state.settings.customRingData = String(reader.result || '');
        state.settings.customRingName = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
        state.settings.ringtone = 'custom';
        saveState();
        toast('已导入自定义铃声：' + state.settings.customRingName);
        openSettings();
        playChime();
      };
      reader.readAsDataURL(file);
    };
    $('ring-remove-custom').onclick = () => {
      state.settings.customRingData = '';
      state.settings.customRingName = '';
      state.settings.ringtone = 'chime';
      saveState(); openSettings(); toast('已移除自定义铃声');
    };
    $('ring-vol').oninput = (ev) => {
      const v = Number(ev.target.value) / 100;
      state.settings.ringVolume = v;
      $('ring-vol-val').textContent = ev.target.value + '%';
      if (RING) RING.setConfig({ volume: v });
      saveState();
    };
    $('set-notify').onclick = async () => {
      if (!state.settings.notify && !window.chronoDesktop && 'Notification' in window) {
        try {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') { toast('未获得桌面通知权限，页面内提醒仍会正常弹出'); return; }
        } catch (e) { toast('当前环境不支持桌面通知，页面内提醒仍会正常弹出'); return; }
      }
      state.settings.notify = !state.settings.notify;
      $('set-notify').classList.toggle('on', state.settings.notify);
      renderNotifyToggle();
      saveState();
    };
    $('set-clear-done').onclick = () => { askClearDoneReminders(); };
    $('set-auto-clean').onclick = () => {
      state.settings.autoCleanDone = !state.settings.autoCleanDone;
      // 重新开启时把本周记为基线，避免刚打开就清掉历史记录
      state.settings.lastAutoCleanWeek = state.settings.autoCleanDone ? weekKey(new Date()) : state.settings.lastAutoCleanWeek;
      $('set-auto-clean').classList.toggle('on', state.settings.autoCleanDone);
      saveState();
      openSettings();
      toast(state.settings.autoCleanDone ? '已开启每周自动清理（每周一执行）' : '已关闭每周自动清理');
    };
    $('set-test-notify').onclick = () => {
      closeModal();
      fireReminder(
        { id: '__test__' },
        '测试提醒 · 桌面通知正常',
        '看到这张提醒卡片和右下角系统通知，说明到点提醒可以准时送达',
        fmtTime(new Date()).slice(0, 5),
        true
      );
      toast('已发送测试提醒');
    };
    $('set-export').onclick = () => {
      const text = JSON.stringify(state, null, 2);
      const filename = `时序备份-${fmtDate(new Date())}.json`;
      if (window.chronoMobile && window.chronoMobile.isIOS) {
        window.chronoMobile.exportBackup(text, filename).then((res) => {
          if (res && res.path) toast('备份已导出，可在分享面板存到「文件」');
        });
        return;
      }
      const blob = new Blob([text], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('备份文件已导出');
    };
    $('set-import').onclick = () => {
      if (window.chronoMobile && window.chronoMobile.isIOS) {
        window.chronoMobile.importBackup().then((res) => {
          if (res && res.json) applyImportedText(res.json);
        });
        return;
      }
      $('set-file').click();
    };
    $('set-file').onchange = (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => applyImportedText(reader.result);
      reader.readAsText(file, 'utf-8');
      ev.target.value = '';
    };
  }

  // ---------- 时钟与主循环 ----------
  function tickClock() {
    const now = new Date();
    $('side-clock-time').textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    $('side-clock-date').textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${WEEK_CN[now.getDay()]}`;
    $('nav-date-label').textContent = `${now.getMonth() + 1}/${now.getDate()}`;
  }

  function renderAll() {
    renderCalendar(); renderNotes(); renderReminders();
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((b) => b.onclick = () => switchView(b.dataset.view));
    document.querySelectorAll('[data-theme-btn]').forEach((b) => b.onclick = () => applyTheme(b.dataset.themeBtn));
    $('theme-quick').onclick = () => applyTheme(state.theme === 'cyber' ? 'nature' : 'cyber');
    $('btn-quick-add').onclick = () => {
      if (ui.view === 'calendar') openEventModal(null, ui.selectedDate);
      else if (ui.view === 'notes') newNote();
      else openReminderModal();
    };
    $('btn-settings').onclick = openSettings;

    $('cal-prev').onclick = () => { const d = new Date(ui.calYear, ui.calMonth - 1, 1); ui.calYear = d.getFullYear(); ui.calMonth = d.getMonth(); renderCalendar(); };
    $('cal-next').onclick = () => { const d = new Date(ui.calYear, ui.calMonth + 1, 1); ui.calYear = d.getFullYear(); ui.calMonth = d.getMonth(); renderCalendar(); };
    $('cal-today').onclick = () => { const now = new Date(); ui.calYear = now.getFullYear(); ui.calMonth = now.getMonth(); ui.selectedDate = fmtDate(now); renderCalendar(); };
    $('chk-cal-rem').onchange = (e) => {
      state.settings.showRemindersOnCal = e.target.checked;
      ui.nlpShowOnCal = e.target.checked;
      saveState(); renderCalendar(); renderReminders();
      toast(e.target.checked ? '定时提醒已同步显示在日历' : '日历已隐藏定时提醒');
    };
    $('btn-add-event').onclick = () => openEventModal(null, ui.selectedDate);
    $('btn-remind-from-day').onclick = () => openReminderModal(null, ui.selectedDate);
    $('btn-mark-from-day').onclick = () => openMarkModal(ui.selectedDate, state.marks[ui.selectedDate]);

    $('note-search').addEventListener('input', (e) => { ui.noteSearch = e.target.value; renderNotes(); });
    $('btn-new-note').onclick = newNote;
    $('btn-empty-new-note').onclick = newNote;
    bindNoteEditor();
    $('btn-pin-note').onclick = () => {
      const note = state.notes.find((n) => n.id === ui.activeNoteId);
      if (!note) return;
      note.pinned = !note.pinned; saveState(); renderNotes(); toast(note.pinned ? '已置顶' : '已取消置顶');
    };
    $('btn-del-note').onclick = () => {
      const note = state.notes.find((n) => n.id === ui.activeNoteId);
      if (!note) return;
      confirmModal('删除笔记', `确定删除「${note.title || '无标题笔记'}」吗？此操作无法撤销。`, () => {
        state.notes = state.notes.filter((n) => n.id !== note.id);
        ui.activeNoteId = state.notes.length ? sortedNotes()[0].id : null;
        saveState(); renderNotes(); toast('笔记已删除');
      });
    };

    bindNlp();
    document.querySelectorAll('#rem-filter .seg').forEach((b) => b.onclick = () => { ui.remFilter = b.dataset.filter; renderReminders(); });
    $('btn-clear-done').onclick = askClearDoneReminders;
    $('btn-new-rem').onclick = () => openReminderModal();
    $('btn-notify-perm').onclick = async () => {
      const turningOn = !state.settings.notify;
      if (turningOn && !window.chronoDesktop) {
        if (!('Notification' in window)) { toast('当前浏览器不支持桌面通知，页面内提醒仍可用'); return; }
        try {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') { toast('未获得通知权限，页面内提醒仍会正常弹出'); return; }
        } catch (e) { toast('当前环境不支持桌面通知，页面内提醒仍可用'); return; }
      }
      state.settings.notify = turningOn;
      saveState();
      renderNotifyToggle();
      const setNotify = $('set-notify');
      if (setNotify) setNotify.classList.toggle('on', turningOn);
      toast(turningOn ? '桌面通知已开启' : '桌面通知已关闭');
    };

    $('modal-close').onclick = closeModal;
    $('modal-backdrop').addEventListener('click', (e) => { if (e.target === $('modal-backdrop')) closeModal(); });
    $('alarm-done').onclick = () => {
      const r = state.reminders.find((x) => x.id === ui.alarmCurrent?.id);
      if (r && r.repeat === 'none') { r.done = true; saveState(); if (ui.view === 'reminders') renderReminders(); }
      closeAlarm();
    };
    $('alarm-snooze').onclick = () => {
      const r = state.reminders.find((x) => x.id === ui.alarmCurrent?.id);
      if (r) snoozeReminder(r, 5);
      closeAlarm();
    };
    $('alarm-mute').onclick = () => {
      ui.alarmMuted = !ui.alarmMuted;
      if (ui.alarmMuted) { if (RING) RING.stop(); }
      else startAlarmRing('alert');
      updateAlarmRingUi();
    };

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if ($('alarm-backdrop').classList.contains('open')) return; // 到点提醒需显式处理
        if ($('modal-backdrop').classList.contains('open')) closeModal();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && ui.view === 'notes') {
        e.preventDefault(); flushNoteSave(); toast('笔记已保存');
      }
    });
  }

  // ---------- 启动 ----------
  const urlTheme = new URLSearchParams(location.search).get('theme');
  if (urlTheme === 'cyber' || urlTheme === 'nature') state.theme = urlTheme;
  applyTheme(state.theme, true);
  bindEvents();
  tickClock();
  renderAll();
  autoCleanDoneIfDue();
  if (window.chronoMobile && window.chronoMobile.isIOS) {
    window.chronoMobileOnNotification = (id, title, body) => {
      const r = state.reminders.find((x) => x.id === id);
      const planned = fmtTime(new Date()).slice(0, 5);
      fireReminder(r || { id: id || '__native__' }, title || (r && r.title) || '定时提醒', body || (r && r.note) || '', planned);
    };
    window.chronoMobile.requestPermissions();
    window.chronoMobile.syncSchedule(state, true);
  }
  if (new URLSearchParams(location.search).get('settings') === '1') openSettings();
  setInterval(() => { tickClock(); checkReminders(); updateCountdowns(); }, 1000);
  setInterval(autoCleanDoneIfDue, 60000);
  saveState();
})();
