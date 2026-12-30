/* =========================================================
   时序 Chrono · 农历 / 二十四节气 / 重要节日（1900 - 2100）
   纯本地计算，无网络依赖
   ========================================================= */
(function (global) {
  'use strict';

  // 1900-2100 年农历编码（位 16 表示闰月大小，低 4 位表示闰月月份）
  const LUNAR_INFO = [
    0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,
    0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
    0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,
    0x06566,0x0d4a0,0x0ea50,0x06e95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
    0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,
    0x06ca0,0x0b550,0x15355,0x04da0,0x0a5b0,0x14573,0x052b0,0x0a9a8,0x0e950,0x06aa0,
    0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,
    0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b5a0,0x195a6,
    0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,
    0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x05ac0,0x0ab60,0x096d5,0x092e0,
    0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,
    0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
    0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,
    0x05aa0,0x076a3,0x096d0,0x04afb,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
    0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,
    0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,
    0x0a2e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,
    0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
    0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,
    0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252,
    0x0d520
  ];

  // 二十四节气（从小寒起，每个节气在 1900 基年内的分钟偏移）
  const TERM_INFO = [
    0,21208,42467,63836,85337,107014,128867,150921,173149,195551,218072,240693,
    263343,285989,308563,331033,353350,375494,397447,419210,440795,462224,483532,504758
  ];
  const TERM_NAMES = [
    '小寒','大寒','立春','雨水','惊蛰','春分','清明','谷雨','立夏','小满','芒种','夏至',
    '小暑','大暑','立秋','处暑','白露','秋分','寒露','霜降','立冬','小雪','大雪','冬至'
  ];
  const MONTH_NAMES = ['正','二','三','四','五','六','七','八','九','十','冬','腊'];
  const DAY_NAMES = [
    '', '初一','初二','初三','初四','初五','初六','初七','初八','初九','初十',
    '十一','十二','十三','十四','十五','十六','十七','十八','十九','二十',
    '廿一','廿二','廿三','廿四','廿五','廿六','廿七','廿八','廿九','三十'
  ];
  const SOLAR_FESTIVALS = {
    '1-1': '元旦', '2-14': '情人节', '3-8': '妇女节', '3-12': '植树节',
    '4-1': '愚人节', '5-1': '劳动节', '5-4': '青年节', '6-1': '儿童节',
    '7-1': '建党节', '8-1': '建军节', '9-10': '教师节', '10-1': '国庆节',
    '12-24': '平安夜', '12-25': '圣诞节'
  };
  const LUNAR_FESTIVALS = {
    '1-1': '春节', '1-15': '元宵节', '2-2': '龙抬头', '5-5': '端午节',
    '7-7': '七夕', '7-15': '中元节', '8-15': '中秋节', '9-9': '重阳节',
    '12-8': '腊八节', '12-23': '小年'
  };

  const BASE_UTC = Date.UTC(1900, 0, 31); // 1900 年正月初一
  const DAY_MS = 86400000;

  function leapMonth(y) { return LUNAR_INFO[y - 1900] & 0xf; }
  function leapDays(y) { return leapMonth(y) ? ((LUNAR_INFO[y - 1900] & 0x10000) ? 30 : 29) : 0; }
  function monthDays(y, m) { return (LUNAR_INFO[y - 1900] & (0x10000 >> m)) ? 30 : 29; }
  function yearDays(y) {
    let sum = 348;
    for (let i = 0x8000; i > 0x8; i >>= 1) sum += (LUNAR_INFO[y - 1900] & i) ? 1 : 0;
    return sum + leapDays(y);
  }

  function solarToLunar(y, m, d) {
    if (y < 1900 || y > 2100) return null;
    const target = Date.UTC(y, m - 1, d);
    let offset = Math.round((target - BASE_UTC) / DAY_MS);
    if (offset < 0) return null;
    let ly = 1900;
    while (ly <= 2100) {
      const days = yearDays(ly);
      if (offset < days) break;
      offset -= days;
      ly++;
    }
    // 显式展开该农历年的 12 个正常月 + 可能的闰月，避免闰月重复扣减
    const leap = leapMonth(ly);
    const months = [];
    for (let i = 1; i <= 12; i++) {
      months.push({ m: i, isLeap: false, days: monthDays(ly, i) });
      if (leap === i) months.push({ m: i, isLeap: true, days: leapDays(ly) });
    }
    let idx = 0;
    while (idx < months.length - 1 && offset >= months[idx].days) {
      offset -= months[idx].days;
      idx++;
    }
    const cur = months[idx];
    const lm = cur.m;
    const isLeap = cur.isLeap;
    const ld = offset + 1;
    return {
      lunarYear: ly, lunarMonth: lm, lunarDay: ld, isLeap: isLeap,
      monthText: (isLeap ? '闰' : '') + MONTH_NAMES[lm - 1] + '月',
      dayText: DAY_NAMES[ld] || ld + '日',
      text: (isLeap ? '闰' : '') + MONTH_NAMES[lm - 1] + '月' + (DAY_NAMES[ld] || ld + '日'),
      monthKey: lm + '-' + ld
    };
  }

  // 按北京时间返回第 n 个节气（0=小寒 ... 23=冬至）的公历日期
  function termDate(y, n) {
    const utcMs = 31556925974.7 * (y - 1900) + TERM_INFO[n] * 60000 + Date.UTC(1900, 0, 6, 2, 5) + 8 * 3600000;
    const dt = new Date(utcMs);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }

  function termOnDate(y, m, d) {
    if (y < 1900 || y > 2100) return null;
    // 只检查当月可能落在此日的前后节气，减少计算量
    for (let n = 0; n < 24; n++) {
      const t = termDate(y, n);
      if (t.y === y && t.m === m && t.d === d) return TERM_NAMES[n];
    }
    // 跨年边界（如 1 月 1 日可能仍在上一年的冬至，但冬至不会到 1 月，可忽略）
    return null;
  }

  function nthWeekday(y, m, weekday, nth) {
    // weekday: 0=周日 ... 6=周六
    const first = new Date(y, m - 1, 1);
    const delta = (weekday - first.getDay() + 7) % 7;
    return 1 + delta + (nth - 1) * 7;
  }

  function info(y, m, d) {
    const lunar = solarToLunar(y, m, d);
    const term = termOnDate(y, m, d);
    const festivals = [];
    const solarKey = m + '-' + d;
    if (SOLAR_FESTIVALS[solarKey]) festivals.push(SOLAR_FESTIVALS[solarKey]);
    if (lunar && !lunar.isLeap) {
      if (lunar.monthKey === '12-' + monthDays(lunar.lunarYear, 12)) festivals.push('除夕');
      else if (LUNAR_FESTIVALS[lunar.monthKey]) festivals.push(LUNAR_FESTIVALS[lunar.monthKey]);
    }
    if (term === '清明') festivals.push('清明节');
    if (m === 5 && d === nthWeekday(y, m, 0, 2)) festivals.push('母亲节');
    if (m === 6 && d === nthWeekday(y, m, 0, 3)) festivals.push('父亲节');
    if (m === 11 && d === nthWeekday(y, m, 4, 4)) festivals.push('感恩节');

    // 格子上优先展示重大节日，其次节气，再次农历初一/普通农历日
    let shortLabel = '';
    let labelType = 'lunar';
    if (festivals.length) { shortLabel = festivals[0]; labelType = 'festival'; }
    else if (term) { shortLabel = term; labelType = 'term'; }
    else if (lunar && lunar.lunarDay === 1) { shortLabel = lunar.monthText; labelType = 'lunar'; }
    else if (lunar) { shortLabel = lunar.dayText; labelType = 'lunar'; }

    const details = [];
    if (lunar) details.push('农历 ' + lunar.text);
    if (term) details.push('节气 · ' + term);
    festivals.forEach((f) => { if (details.indexOf(f) < 0) details.push(f); });

    return { lunar, term, festivals, shortLabel, labelType, details };
  }

  global.ChronoLunar = { info, solarToLunar, termOnDate, termDate, TERM_NAMES };
})(typeof window !== 'undefined' ? window : globalThis);
