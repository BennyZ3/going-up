// Every sound is made here from tones and noise, so there are no audio files to download.
// Everyone is in the same room, so normally only the host's phone plays them (see soundOn in index.html).
const Sound = (() => {
  const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
  const note = midi => 440 * 2 ** ((midi - 69) / 12);
  const climb = (base, step = 0) => base * 2 ** (PENTATONIC[Math.min(step, 9)] / 12);

  // One tone. f2 slides the pitch, g is loudness, d is how long it takes to die away. steady keeps it level until near the end.
  function tone(c, out, { t, f, f2, d, g, type = 'sine', attack = .004, low, steady }) {
    const o = c.createOscillator(), v = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + attack); if (steady) v.gain.setValueAtTime(g, t + d * .8); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    let end = v;
    if (low) { end = c.createBiquadFilter(); end.type = 'lowpass'; end.frequency.value = low; v.connect(end); }
    o.connect(v); end.connect(out); o.start(t); o.stop(t + d + .05);
  }
  let hiss;
  function noise(c, out, { t, d, g, f, f2, type = 'bandpass', q = 1, attack = .004 }) {
    if (!hiss || hiss.sampleRate !== c.sampleRate) {
      hiss = c.createBuffer(1, c.sampleRate, c.sampleRate);
      const data = hiss.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource(), filter = c.createBiquadFilter(), v = c.createGain();
    s.buffer = hiss; s.loop = true;
    filter.type = type; filter.Q.value = q; filter.frequency.setValueAtTime(f, t);
    if (f2) filter.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + attack); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    s.connect(filter); filter.connect(v); v.connect(out); s.start(t); s.stop(t + d + .05);
  }
  function bell(c, out, t, f, g = .3, d = 2.2) {
    for (const [times, loud, long] of [[1, 1, 1], [2.01, .35, .6], [3.02, .16, .35], [5.1, .07, .12]]) tone(c, out, { t, f: f * times, d: d * long, g: g * loud });
  }

  const sounds = {
    ding: (c, o, t, { step }) => bell(c, o, t, climb(587, step)), // a note higher for every floor
    chime: (c, o, t) => { bell(c, o, t, 988, .26); bell(c, o, t + .34, 784, .26, 2.6); },
    doors: (c, o, t) => { noise(c, o, { t, d: .6, g: .3, f: 420, f2: 1500, attack: .12 }); tone(c, o, { t, f: 95, d: .55, g: .12, type: 'triangle', attack: .1 }); tone(c, o, { t: t + .55, f: 170, f2: 70, d: .16, g: .4 }); },
    ride: (c, o, t) => { tone(c, o, { t, f: 140, f2: 215, d: .58, g: .13, type: 'sawtooth', attack: .08, low: 620, steady: true }); tone(c, o, { t, f: 282, f2: 428, d: .58, g: .06, type: 'triangle', attack: .08, steady: true }); },
    near: (c, o, t, { step }) => { bell(c, o, t, climb(587, step), .2, .7); tone(c, o, { t: t + .05, f: 330, f2: 250, d: .22, g: .1, type: 'sawtooth', low: 900 }); tone(c, o, { t: t + .28, f: 250, f2: 340, d: .2, g: .09, type: 'sawtooth', low: 900 }); },
    snap: (c, o, t) => { noise(c, o, { t, d: .07, g: .8, f: 2600, type: 'highpass' }); tone(c, o, { t, f: 740, f2: 95, d: .42, g: .3, type: 'sawtooth', low: 2200 }); tone(c, o, { t: t + .13, f: 190, f2: 60, d: .35, g: .6 }); noise(c, o, { t: t + .13, d: .25, g: .3, f: 300, type: 'lowpass' }); },
    sent: (c, o, t) => { tone(c, o, { t, f: 520, f2: 800, d: .16, g: .4, type: 'triangle' }); noise(c, o, { t, d: .03, g: .15, f: 3000 }); },
    clueIn: (c, o, t, { step }) => tone(c, o, { t, f: climb(440, step), d: .26, g: .36, type: 'triangle' }),
    move: (c, o, t) => { noise(c, o, { t, d: .16, g: .45, f: 700, f2: 1700 }); tone(c, o, { t: t + .1, f: 330, f2: 220, d: .1, g: .4, type: 'triangle' }); },
    tick: (c, o, t, { step }) => tone(c, o, { t, f: step ? 1480 : 1100, d: .08, g: .3, type: 'triangle' }),
    join: (c, o, t) => { tone(c, o, { t, f: 523, d: .2, g: .32, type: 'triangle' }); tone(c, o, { t: t + .1, f: 784, d: .34, g: .32, type: 'triangle' }); },
    repair: (c, o, t) => { for (let i = 0; i < 4; i++) noise(c, o, { t: t + i * .09, d: .04, g: .35, f: 1800 + i * 250, q: 4 }); bell(c, o, t + .4, 1175, .2, .9); },
    good: (c, o, t) => [523, 659, 784, 1047].forEach((f, i) => bell(c, o, t + i * .1, f, .2, i === 3 ? 2.6 : 1)),
    bad: (c, o, t) => [392, 349, 294].forEach((f, i) => tone(c, o, { t: t + i * .24, f, f2: f * (i === 2 ? .8 : .97), d: i === 2 ? .6 : .26, g: .26, type: 'sawtooth', low: 1100, attack: .02 })),
    win: (c, o, t) => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => bell(c, o, t + i * .12, f, .18, .7));
      for (const f of [523, 784, 1047, 1319]) bell(c, o, t + .75, f, .12, 2.2);
      for (const at of [1.1, 1.6, 2.3]) noise(c, o, { t: t + at, d: .5, g: .22, f: 900, f2: 200, type: 'lowpass' });
    },
    lose: (c, o, t) => {
      tone(c, o, { t, f: 620, f2: 70, d: 1.3, g: .17, type: 'sawtooth', low: 1500, attack: .03, steady: true });
      noise(c, o, { t, d: 1.25, g: .14, f: 1600, f2: 300, attack: .5 });
      noise(c, o, { t: t + 1.25, d: .7, g: .6, f: 900, f2: 120, type: 'lowpass' }); tone(c, o, { t: t + 1.25, f: 130, f2: 45, d: .5, g: .6 });
    },
  };

  // ---------- elevator music: an original tune, a jazzy big-city stroll in the sounds of an old handheld game ----------
  const BEAT = .5, BAR = BEAT * 4;
  // Each bar: [chord, walking bass (one note a beat), tune as [eighth, note, length in eighths], answering bells]
  const A = [
    [[64, 67, 72], [53, 57, 60, 57], [[0, 76, 1], [1, 77, 1], [3, 81, 3]]],
    [[65, 69, 72], [50, 53, 57, 53], [[0, 79, 1], [1, 77, 1], [3, 74, 3], [7, 72, 1]]],
    [[65, 70, 74], [55, 58, 50, 53], [[0, 74, 1], [1, 77, 1], [3, 82, 3], [6, 81, 1], [7, 79, 1]]],
    [[64, 70, 74], [48, 52, 55, 58], [[0, 76, 3], [4, 79, 1], [5, 76, 1], [6, 72, 2]]],
    [[64, 67, 72], [57, 60, 52, 55], [[0, 76, 1], [1, 79, 1], [3, 84, 3], [7, 81, 1]]],
    [[66, 72, 76], [50, 54, 57, 54], [[0, 78, 2], [2, 81, 1], [3, 84, 2]], [[6, 90], [7, 93]]],
    [[65, 70, 74], [55, 50, 58, 55], [[0, 82, 1], [1, 81, 1], [2, 79, 1], [3, 77, 2], [5, 74, 2]]],
    [[64, 70, 72], [48, 55, 52, 50], [[0, 76, 2], [3, 74, 1], [4, 72, 2]], [[6, 88], [7, 91]]],
  ];
  const B = [
    [[65, 69, 74], [46, 50, 53, 50], [[0, 86, 3], [3, 84, 1], [4, 81, 2], [6, 77, 2]]],
    [[65, 68, 74], [47, 50, 53, 56], [[0, 80, 3], [3, 77, 1], [4, 74, 3]]],
    [[65, 69, 72], [48, 53, 57, 53], [[0, 72, 1], [1, 77, 1], [2, 81, 2], [4, 84, 3]]],
    [[66, 72, 76], [50, 54, 57, 60], [[0, 81, 1], [1, 78, 1], [3, 74, 2]], [[5, 86], [6, 90], [7, 93]]],
    [[65, 70, 74], [55, 58, 50, 53], [[0, 74, 1], [1, 79, 1], [2, 82, 2], [4, 86, 3]]],
    [[65, 71, 74], [55, 59, 53, 50], [[0, 83, 2], [2, 79, 1], [3, 77, 3]]],
    [[65, 70, 72], [48, 53, 55, 53], [[0, 79, 1], [1, 77, 1], [3, 82, 2], [5, 79, 2]]],
    [[64, 70, 72], [48, 52, 50, 52], [[0, 76, 4], [6, 72, 1], [7, 74, 1]]],
  ];
  const SONG = [...A, ...A, ...B, ...A];
  function bar(c, out, t, i) {
    const at = eighth => t + (Math.floor(eighth / 2) + (eighth % 2) * 2 / 3) * BEAT; // swung: every second eighth comes late
    const [chord, bass, tune, bells = []] = SONG[i % SONG.length], middle = i % SONG.length >= 16 && i % SONG.length < 24;
    bass.forEach((n, k) => { tone(c, out, { t: at(k * 2), f: note(n), d: BEAT * .85, g: k % 2 ? .3 : .36, type: 'triangle', attack: .008 }); tone(c, out, { t: at(k * 2), f: note(n) * 2, d: .12, g: .06 }); });
    for (const e of i % 2 ? [2, 5] : [0, 3, 6]) for (const n of chord) tone(c, out, { t: at(e), f: note(n), d: .2, g: .05, type: 'square', attack: .008, low: 1500 });
    for (const e of [0, 2, 3, 4, 6, 7]) noise(c, out, { t: at(e), d: e % 4 === 2 ? .09 : .045, g: e % 2 ? .04 : .07, f: 7000, type: 'highpass' });
    for (const e of [2, 6]) noise(c, out, { t: at(e), d: .1, g: .09, f: 1900, q: .8 }); // brushes
    // A reedy lead that hands over to something more like a flute in the middle.
    for (const [e, n, len] of tune) {
      const d = at(e + len) - at(e) + (len > 1 ? .06 : -.02);
      if (middle) { tone(c, out, { t: at(e), f: note(n), d: d + .08, g: .14, type: 'triangle', attack: .025, steady: true }); tone(c, out, { t: at(e), f: note(n) * 2, d, g: .04, attack: .03 }); }
      else { tone(c, out, { t: at(e), f: note(n), d, g: .11, type: 'square', attack: .01, low: 2400, steady: true }); tone(c, out, { t: at(e), f: note(n) * 1.003, d, g: .08, type: 'triangle', attack: .01 }); }
    }
    for (const [e, n] of bells) tone(c, out, { t: at(e), f: note(n), d: .6, g: .09 });
  }

  const MUSIC_LEVEL = .2;
  function mixer(c) {
    const squash = c.createDynamicsCompressor(); // evens out loud and overlapping sounds, so they don't distort
    squash.threshold.value = -12; squash.knee.value = 8; squash.ratio.value = 8;
    const out = c.createGain(), main = c.createGain(), music = c.createGain();
    main.gain.value = 1; music.gain.value = MUSIC_LEVEL; out.gain.value = .85;
    main.connect(squash); music.connect(squash); squash.connect(out); out.connect(c.destination);
    return { main, music };
  }

  let ctx, main, music, tape, timer, nextBar, barIndex, effects = false, musicOn = false, playing = false;
  function build() {
    ctx = new (window.AudioContext ?? window.webkitAudioContext)();
    ({ main, music } = mixer(ctx));
  }
  function keepPlaying() {
    if (ctx.state !== 'running') return;
    if (nextBar < ctx.currentTime) nextBar = ctx.currentTime + .1; // the phone was asleep
    while (nextBar < ctx.currentTime + 1.2) { bar(ctx, tape, nextBar, barIndex++); nextBar += BAR; }
  }
  function tuneIn() {
    if (!ctx) return;
    const play = musicOn && playing;
    if (play === !!timer) return;
    // Bars are queued ahead of time, so each start gets its own fader. The old one stays silent, and the tunes never overlap.
    if (play) { tape = ctx.createGain(); tape.gain.value = 0; tape.connect(music); }
    tape.gain.setTargetAtTime(play ? 1 : 0, ctx.currentTime, play ? .5 : .15);
    if (play) { nextBar = ctx.currentTime + .1; barIndex = 0; timer = setInterval(keepPlaying, 300); keepPlaying(); }
    else { clearInterval(timer); timer = null; }
  }

  return {
    sounds, bar, BAR, BARS: SONG.length, mixer,
    // Browsers only allow sound after a tap, so this runs on every tap until it works.
    unlock() { if (!effects && !musicOn) return; if (!ctx) build(); if (ctx.state !== 'running') ctx.resume().then(tuneIn, () => {}); },
    // Effects and music are switched separately. now says whether this is a part of the game that has music.
    set(wantEffects, wantMusic, now) {
      const turnedOn = (wantEffects && !effects) || (wantMusic && !musicOn);
      effects = wantEffects; musicOn = wantMusic; playing = now;
      if (turnedOn && navigator.userActivation?.hasBeenActive) this.unlock(); // the tap that made the room counts
      tuneIn();
    },
    play(name, { delay = 0, step = 0 } = {}) { if (effects && ctx?.state === 'running' && !document.hidden) sounds[name](ctx, main, ctx.currentTime + .01 + delay, { step }); },
    sleep(asleep) { if (ctx) asleep ? ctx.suspend() : (effects || musicOn) && ctx.resume().catch(() => {}); },
    get state() { return { effects, music: !!timer, ctx: ctx?.state ?? 'none' }; },
  };
})();
