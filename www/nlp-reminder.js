/* =========================================================
   时序 Chrono · 自然语言提醒解析 + 重复规则计算
   纯本地规则引擎，无网络、无外部依赖
   ========================================================= */
(function (global) {
  'use strict';

  const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const WD = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0, 七: 0 };
  const WD_CN = ['日', '一', '二', '三', '四', '五', '六'];
  const DAY_MS = 86400000;

  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const fmtDateTime = (d) => `${fmtDate(d)}T${fmtTime(d)}`;
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const parseDateTime = (s) => {
    const [dp, tp] = (s || '').split('T');
    const [y, m, d] = (dp || '').split('-').map(Number);
    const [hh, mm] = (tp || '09:00').split(':').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
  };

  function normalize(s) {
    return String(s || '')
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[：]/g, ':')
      .replace(/[，]/g, ',')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cnNum(str) {
    if (!str) return NaN;
    if (/^\d+$/.test(str)) return Number(str);
    const t = str.replace(/两/g, '二');
    if (t.length === 1) return CN[t] !== undefined ? CN[t] : NaN;
    let total = 0, section = 0, num = 0;
    for (const ch of t) {
      if (CN[ch] !== undefined) num = CN[ch];
      else if (ch === '十') { section += (num || 1) * 10; num = 0; }
      else if (ch === '百') { section += (num || 1) * 100; num = 0; }
      else if (ch === '千') { total += (section + num || 1) * 1000; section = 0; num = 0; }
      else if (ch === '零') { /* skip */ }
      else return NaN;
    }
    const val = total + section + num;
    return val > 0 ? val : NaN;
  }

  function numToken() { return '(\\d{1,3}|[零〇一二两三四五六七八九十百]+)'; }

  // ---------- 时间 ----------
  function extractTime(text) {
    // 1) 09:30 / 9:30
    let m = text.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
    if (m) {
      const hh = Number(m[1]), mm = Number(m[2]);
      if (hh <= 23 && mm <= 59) return { hh, mm, matched: m[0] };
    }
    // 2) 上午九点半 / 下午3点 / 晚上八点一刻 / 8点
    const periodRe = '(凌晨|早上|早晨|上午|中午|午后|下午|傍晚|晚上|夜里|深夜)?';
    const re = new RegExp(periodRe + '\\s*' + numToken() + '\\s*[点时]\\s*(半|' + numToken() + '\\s*分?)?');
    m = text.match(re);
    if (!m) return null;
    const period = m[1] || '';
    const rawH = cnNum(m[2]);
    let rawM = 0;
    if (m[3]) rawM = m[3] === '半' ? 30 : (cnNum(m[4]) || 0);
    if (!isFinite(rawH) || rawH > 23 || rawM > 59) return null;
    let hh = rawH;
    if (/下午|傍晚|晚上|夜里|深夜|午后/.test(period) && hh < 12) hh += 12;
    else if (/中午/.test(period) && hh < 11) hh += 12;
    else if (/凌晨/.test(period) && hh === 12) hh = 0;
    return { hh, mm: rawM, matched: m[0] };
  }

  // ---------- 日期 ----------
  function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
  function daysBetween(a, b) {
    return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY_MS);
  }
  function weekdayOfOneTime(text, now) {
    let m = text.match(/([下这本]?\s*[周星期])\s*([一二三四五六日天])/);
    if (!m) return null;
    const wd = WD[m[2]];
    const cur = (now.getDay() + 6) % 7; // 周一=0
    const target = (wd + 6) % 7;
    let delta = target - cur;
    if (/下/.test(m[1])) delta = (7 - cur) + target; // 下周X：先到下周一，再加星期偏移
    else if (delta <= 0 && !/这|本/.test(m[1])) delta += 7;
    return { date: addDays(now, delta), matched: m[0], wd, explicit: /[下这本]/.test(m[1]) };
  }

  function extractDate(text, now) {
    const year = now.getFullYear();
    let m = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]?/);
    if (m) return { date: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), matched: m[0], precision: 'day' };
    m = text.match(/(\d{4})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})/);
    if (m) return { date: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), matched: m[0], precision: 'day' };
    m = text.match(new RegExp(numToken() + '\\s*月\\s*' + numToken() + '\\s*[号日]'));
    if (m) {
      const mm = cnNum(m[1]), dd = cnNum(m[2]);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        let y = year;
        const candidate = new Date(y, mm - 1, dd);
        if (candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) y++;
        return { date: new Date(y, mm - 1, dd), matched: m[0], precision: 'day' };
      }
    }
    m = text.match(/(\d{1,2})\s*[-/]\s*(\d{1,2})(?!\d)/);
    if (m) {
      const mm = Number(m[1]), dd = Number(m[2]);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
        let y = year;
        const candidate = new Date(y, mm - 1, dd);
        if (candidate < new Date(now.getFullYear(), now.getMonth(), now.getDate())) y++;
        return { date: new Date(y, mm - 1, dd), matched: m[0], precision: 'day' };
      }
    }
    const rel = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 后天: 2, 大后天: 3 };
    for (const k of Object.keys(rel)) {
      if (text.includes(k)) return { date: addDays(now, rel[k]), matched: k, precision: 'day' };
    }
    const wdOne = weekdayOfOneTime(text, now);
    if (wdOne) return { date: wdOne.date, matched: wdOne.matched, precision: 'day' };
    return null;
  }

  // ---------- 重复规则 ----------
  function extractRule(text, now, fallbackDate, fallbackTime) {
    let m = text.match(new RegExp('每隔\\s*' + numToken() + '\\s*(天|日)'));
    if (m) {
      const n = cnNum(m[1]);
      if (n >= 1 && n <= 3660) {
        return { repeat: 'every_n_days', rule: { interval: n, startDate: fmtDate(fallbackDate) }, matched: m[0],
          label: `每隔 ${n} 天` };
      }
    }
    m = text.match(new RegExp('每\\s*(?:' + numToken() + '\\s*)?[天日]'));
    if (m) return { repeat: 'daily', rule: { startDate: fmtDate(fallbackDate) }, matched: m[0], label: '每天' };

    m = text.match(new RegExp('每隔\\s*' + numToken() + '\\s*(周|星期)'));
    if (m) {
      const n = cnNum(m[1]);
      if (n >= 1 && n <= 260) {
        const wdObj = extractWeekdays(text, now);
        const wd = wdObj ? wdObj.weekdays[0] : fallbackDate.getDay();
        return { repeat: 'weekly_days', rule: { weekdays: [wd], intervalWeeks: n, startDate: fmtDate(fallbackDate) },
          matched: m[0] + (wdObj ? wdObj.matched : ''), label: `每隔 ${n} 周 · 周${WD_CN[wd]}` };
      }
    }

    const nth = text.match(new RegExp('每\\s*月\\s*第?\\s*' + numToken() + '\\s*个?\\s*(周|星期)\\s*([一二三四五六日天])'));
    if (nth) {
      const order = cnNum(nth[1]), wd = WD[nth[3]];
      if (order >= 1 && order <= 5) {
        return { repeat: 'monthly_nth_weekday', rule: { nth: order, weekday: wd, startDate: fmtDate(fallbackDate) },
          matched: nth[0], label: `每月第 ${order} 个周${WD_CN[wd]}` };
      }
    }

    m = text.match(new RegExp('每\\s*月\\s*' + numToken() + '\\s*[号日]'));
    if (m) {
      const day = cnNum(m[1]);
      if (day >= 1 && day <= 31) {
        return { repeat: 'monthly', rule: { monthDay: day, startDate: fmtDate(fallbackDate) }, matched: m[0],
          label: `每月 ${day} 号` };
      }
    }
    if (/每\s*月/.test(text)) {
      return { repeat: 'monthly', rule: { monthDay: fallbackDate.getDate(), startDate: fmtDate(fallbackDate) },
        matched: '每月', label: `每月 ${fallbackDate.getDate()} 号` };
    }

    const wdObj = extractWeekdays(text, now);
    if (wdObj) {
      const list = wdObj.weekdays.slice().sort((a, b) => (a + 6) % 7 - (b + 6) % 7);
      return { repeat: 'weekly_days', rule: { weekdays: list, intervalWeeks: 1, startDate: fmtDate(fallbackDate) },
        matched: wdObj.matched, label: '每周' + list.map((w) => WD_CN[w]).join('、') };
    }
    if (/每\s*(周|星期)/.test(text)) {
      return { repeat: 'weekly', rule: { startDate: fmtDate(fallbackDate) }, matched: '每周', label: '每周' };
    }
    if (/每\s*年/.test(text)) {
      return { repeat: 'yearly', rule: { startDate: fmtDate(fallbackDate) }, matched: '每年', label: '每年' };
    }
    return { repeat: 'none', rule: {}, matched: '', label: '仅此一次' };
  }

  function extractWeekdays(text, now) {
    // 仅在「每(周|星期)」或「每隔N周」之后读取连续星期字符（允许顿号/和/空格）
    const head = text.match(/(?:每隔\s*\d+\s*(?:周|星期)|每\s*(?:周|星期))/);
    if (!head) return null;
    let rest = text.slice(head.index + head[0].length);
    const seg = rest.match(/^(?:周|星期)?([一二三四五六日天、,，\s和及]+)/);
    if (!seg) return null;
    const chars = seg[1].replace(/[\s、,，和及]/g, '');
    const list = [];
    for (const ch of chars) {
      if (WD[ch] !== undefined && list.indexOf(WD[ch]) < 0) list.push(WD[ch]);
    }
    if (!list.length) return null;
    return { weekdays: list, matched: head[0] + seg[0] };
  }

  // ---------- 标题与备注 ----------
  function extractNote(text) {
    const m = text.match(/(?:备注|说明|附注)\s*[:：]\s*(.+)$/);
    return m ? { note: m[1].trim(), matched: m[0] } : { note: '', matched: '' };
  }

  function extractTitle(text, removed) {
    let t = text;
    // 按长度降序移除已识别片段，避免短片段误删
    removed.filter(Boolean).sort((a, b) => b.length - a.length).forEach((frag) => {
      t = t.split(frag).join(' ');
    });
    t = t
      .replace(/^(请|帮我|给我|帮忙|麻烦|安排|设定|设置|新建|添加|创建|加个|设个)+/g, '')
      .replace(/^(从\s*\S+?\s*(开始|起)|于\s*\S+?\s*(开始|起))/, '')
      .replace(/(开始|起)\s*(提醒我|提醒|叫我|记得)?/g, ' ')
      .replace(/(提醒我|提醒自己|提醒|叫我|记得|别忘了|别忘|不要忘|定时|定期|一下|一次)/g, ' ')
      .replace(/(重要|务必|紧急|不要迟到)/g, ' ')
      .replace(/[,，。！!?？:：;；()（）「」"'\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    // 去掉残留的孤立时间/日期数字
    t = t.replace(/^(上午|下午|早上|晚上|中午|凌晨)\s*/, '').replace(/^\d{1,2}:\d{2}\s*/, '').trim();
    if (t.length > 60) t = t.slice(0, 60);
    return t || '定时提醒';
  }

  // ---------- 主解析入口 ----------
  function parse(input, nowDate) {
    const text = normalize(input);
    if (!text) return { ok: false, reason: '请输入自然语言描述' };
    const now = nowDate ? new Date(nowDate) : new Date();

    const timeInfo = extractTime(text);
    const dateInfo = extractDate(text, now);
    const noteInfo = extractNote(text);
    const cleanForRule = text.replace(noteInfo.matched, '');
    const priority = /重要|务必|紧急|一定要/.test(cleanForRule) ? 'high' : 'normal';

    // 「从X开始」明确起始日；否则用识别到的日期，再否则用今天
    let startMatch = cleanForRule.match(/从\s*(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[号日]|\d{1,2}\s*月\s*\d{1,2}\s*[号日]|今天|明天|后天|大后天|下周[一二三四五六日天])/);
    let startDate = dateInfo ? dateInfo.date : new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let startMatched = dateInfo ? dateInfo.matched : '';
    if (startMatch) {
      const sub = extractDate(startMatch[1], now);
      if (sub) { startDate = sub.date; startMatched = startMatch[0]; }
    }

    const hh = timeInfo ? timeInfo.hh : 9;
    const mm = timeInfo ? timeInfo.mm : 0;
    const firstDateTime = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate(), hh, mm, 0, 0);
    const ruleInfo = extractRule(cleanForRule, now, startDate, { hh, mm });

    // 如果是一次性且用户说的是「下周三」等，日期已由 extractDate 解析
    const removed = [
      timeInfo && timeInfo.matched,
      dateInfo && dateInfo.matched,
      noteInfo.matched,
      ruleInfo.matched,
      startMatched
    ];
    let title = extractTitle(text, removed);
    if (/重要|务必|紧急/.test(text) && title === '定时提醒') title = '重要提醒';

    let datetime = fmtDateTime(firstDateTime);
    const candidate = { datetime, repeat: ruleInfo.repeat, rule: ruleInfo.rule, done: false };
    if (ruleInfo.repeat !== 'none') {
      const first = nextOccurrence(candidate, now);
      if (first) datetime = first;
    }
    const result = {
      ok: true,
      title,
      datetime,
      repeat: ruleInfo.repeat,
      rule: ruleInfo.rule,
      priority,
      note: noteInfo.note,
      repeatLabel: ruleInfo.label,
      timeText: `${pad(hh)}:${pad(mm)}`
    };
    result.summary = buildSummary(result);
    return result;
  }

  function buildSummary(r) {
    const base = `${fmtDate(parseDateTime(r.datetime))} ${fmtTime(parseDateTime(r.datetime))}`;
    const ruleText = repeatLabel(r);
    return `${r.title} · ${ruleText === '仅此一次' ? base : base + ' 起，' + ruleText}`;
  }

  function repeatLabel(r) {
    if (!r || !r.repeat || r.repeat === 'none') return '仅此一次';
    const rule = r.rule || {};
    switch (r.repeat) {
      case 'daily': return '每天';
      case 'weekly': return '每周';
      case 'monthly': return rule.monthDay ? `每月 ${rule.monthDay} 号` : '每月';
      case 'every_n_days': return `每隔 ${rule.interval || 1} 天`;
      case 'every_n_weeks': return `每隔 ${rule.interval || 1} 周`;
      case 'weekly_days': {
        const wds = (rule.weekdays || []).map((w) => '周' + WD_CN[w]).join('、');
        const n = rule.intervalWeeks || 1;
        return (n > 1 ? `每隔 ${n} 周 ` : '每') + (wds || '每周');
      }
      case 'monthly_nth_weekday': return `每月第 ${rule.nth} 个周${WD_CN[rule.weekday]}`;
      case 'yearly': return '每年';
      default: return '定期重复';
    }
  }

  // ---------- 重复日计算 ----------
  function anchorOf(r) {
    const s = (r.rule && r.rule.startDate) || parseDateTime(r.datetime);
    return typeof s === 'string' ? parseDate(s) : new Date(s.getFullYear(), s.getMonth(), s.getDate());
  }

  function nthWeekday(y, m, weekday, nth) {
    const first = new Date(y, m - 1, 1);
    const delta = (weekday - first.getDay() + 7) % 7;
    const d = 1 + delta + (nth - 1) * 7;
    return new Date(y, m - 1, d).getMonth() === m - 1 ? d : 0;
  }

  function occursOn(r, y, m, d) {
    if (!r || r.done) return false;
    const target = new Date(y, m - 1, d);
    const anchor = anchorOf(r);
    const diff = daysBetween(anchor, target);
    if (diff < 0) return false;
    const rule = r.rule || {};
    switch (r.repeat) {
      case 'none': return fmtDate(target) === fmtDate(parseDateTime(r.datetime));
      case 'daily': return true;
      case 'weekly': return target.getDay() === parseDateTime(r.datetime).getDay();
      case 'every_n_days': {
        const n = Math.max(1, Number(rule.interval) || 1);
        return diff % n === 0;
      }
      case 'every_n_weeks': {
        const n = Math.max(1, Number(rule.interval) || 1);
        return target.getDay() === anchor.getDay() && Math.floor(diff / 7) % n === 0;
      }
      case 'weekly_days': {
        const wds = rule.weekdays && rule.weekdays.length ? rule.weekdays : [anchor.getDay()];
        if (wds.indexOf(target.getDay()) < 0) return false;
        const n = Math.max(1, Number(rule.intervalWeeks) || 1);
        if (n === 1) return true;
        // 以起始日所在自然周（周一为一周起点）为第 0 周
        const weekStart = (dt) => addDays(dt, -((dt.getDay() + 6) % 7));
        const weeks = Math.round(daysBetween(weekStart(anchor), weekStart(target)) / 7);
        return weeks % n === 0;
      }
      case 'monthly': {
        const want = Number(rule.monthDay) || anchor.getDate();
        const last = new Date(y, m, 0).getDate();
        return d === Math.min(want, last);
      }
      case 'monthly_nth_weekday': {
        const day = nthWeekday(y, m, rule.weekday, rule.nth);
        return day > 0 && d === day;
      }
      case 'yearly': {
        const base = parseDateTime(r.datetime);
        return m === base.getMonth() + 1 && d === base.getDate();
      }
      default: return false;
    }
  }

  function nextOccurrence(r, from) {
    if (!r || r.done) return null;
    const start = from ? new Date(from) : new Date();
    const anchor = anchorOf(r);
    const base = new Date(Math.max(start.getTime(), anchor.getTime()));
    const time = parseDateTime(r.datetime);
    const hh = time.getHours(), mm = time.getMinutes();
    const begin = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    const limit = 366 * 4;
    for (let i = 0; i <= limit; i++) {
      const d = addDays(begin, i);
      if (!occursOn(r, d.getFullYear(), d.getMonth() + 1, d.getDate())) continue;
      const dt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0);
      if (dt > start) return fmtDateTime(dt);
    }
    return null;
  }

  global.ChronoNLP = {
    parse, repeatLabel, occursOn, nextOccurrence,
    fmtDate, fmtTime, fmtDateTime, parseDate, parseDateTime, cnNum
  };
})(typeof window !== 'undefined' ? window : globalThis);
