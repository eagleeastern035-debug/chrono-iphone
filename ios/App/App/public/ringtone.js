/* =========================================================
   时序 Chrono · 响铃引擎
   - 基本模式：播放一次
   - 提醒模式：循环响铃直到处理 / 手动静音
   - 内置合成音色 + 用户导入的本地音频（不联网）
   ========================================================= */
(function (global) {
  'use strict';

  const TONES = [
    { id: 'chime', label: '清铃', desc: '默认 · 明亮三音' },
    { id: 'bell', label: '钟声', desc: '清脆双音钟鸣' },
    { id: 'pulse', label: '脉冲', desc: '紧凑双响提示' },
    { id: 'gentle', label: '柔音', desc: '舒缓琶音' },
    { id: 'custom', label: '自定义', desc: '导入本地音频' }
  ];

  let audioCtx = null;
  let customAudio = null;
  let loopTimer = null;
  let activeAudio = null;
  let playing = false;
  let config = { tone: 'chime', customData: '', volume: 0.8, theme: 'cyber' };

  function getCtx() {
    const Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx || audioCtx.state === 'closed') audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function note(ctx, freq, start, dur, type, vol) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  function synthOnce(toneId) {
    const ctx = getCtx();
    if (!ctx) return;
    const v = Math.max(0.02, Math.min(1, Number(config.volume == null ? 0.8 : config.volume))) * 0.22;
    const nature = config.theme === 'nature';
    const t = ctx.currentTime + 0.01;

    if (toneId === 'bell') {
      // 双音钟鸣 + 泛音
      [783.99, 1046.5].forEach((f, i) => {
        const s = t + i * 0.42;
        note(ctx, f, s, 1.15, 'sine', v * 0.9);
        note(ctx, f * 2.01, s, 0.7, 'sine', v * 0.28);
      });
    } else if (toneId === 'pulse') {
      // 急促双响，适合持续提醒模式
      for (let i = 0; i < 4; i++) {
        const s = t + i * 0.24;
        note(ctx, i % 2 === 0 ? 880 : 1174.66, s, 0.16, 'square', v * 0.42);
      }
    } else if (toneId === 'gentle') {
      // 柔和自然琶音
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        note(ctx, f, t + i * 0.16, 0.9, 'sine', v * 0.72);
      });
    } else {
      // 默认清铃：科技风明亮 / 自然风柔和
      const notes = nature ? [523.25, 659.25, 783.99] : [659.25, 987.77, 1318.5];
      notes.forEach((f, i) => note(ctx, f, t + i * 0.18, 0.55, nature ? 'sine' : 'triangle', v));
    }
  }

  function stopAudio() {
    if (activeAudio) {
      try { activeAudio.pause(); activeAudio.currentTime = 0; } catch (e) {}
      activeAudio = null;
    }
  }

  function customOnce(loop) {
    if (!config.customData) return false;
    try {
      if (!customAudio || customAudio.src !== config.customData) {
        customAudio = new Audio(config.customData);
      }
      stopAudio();
      activeAudio = customAudio;
      activeAudio.loop = !!loop;
      activeAudio.volume = Math.max(0, Math.min(1, Number(config.volume == null ? 0.8 : config.volume)));
      const p = activeAudio.play();
      if (p && p.catch) p.catch(() => {});
      return true;
    } catch (e) { return false; }
  }

  function playOnce(toneId) {
    const id = toneId || config.tone || 'chime';
    if (id === 'custom') {
      if (!customOnce(false)) synthOnce('chime');
    } else {
      synthOnce(id);
    }
  }

  function stop() {
    playing = false;
    if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
    stopAudio();
  }

  function start(opts) {
    stop();
    const mode = (opts && opts.mode) || 'basic';
    if (opts && opts.tone) config.tone = opts.tone;
    if (opts && opts.customData != null) config.customData = opts.customData;
    if (opts && opts.volume != null) config.volume = opts.volume;
    if (opts && opts.theme) config.theme = opts.theme;

    if (mode === 'alert') {
      playing = true;
      if (config.tone === 'custom') {
        // 自定义音频直接循环播放，不重复重启
        if (!customOnce(true)) {
          const tick = () => { if (playing) synthOnce('chime'); };
          tick();
          loopTimer = setInterval(tick, 1800);
        }
      } else {
        const tick = () => { if (playing) synthOnce(config.tone); };
        tick();
        const interval = config.tone === 'bell' ? 2400 : config.tone === 'gentle' ? 2100 : 1800;
        loopTimer = setInterval(tick, interval);
      }
    } else {
      playOnce(config.tone);
    }
  }

  function setConfig(partial) {
    Object.assign(config, partial || {});
  }

  global.ChronoRingtone = {
    TONES, start, playOnce, stop, setConfig,
    isPlaying: () => playing
  };
})(typeof window !== 'undefined' ? window : globalThis);
