// Works out what just happened by comparing the last screen with the new one, then plays the sound and animation for it.
// Every animation ends on the page's normal look, so skipping them all (reduced motion) loses nothing.
const Effects = (() => {
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const all = (sel, box = document) => [...box.querySelectorAll(sel)];
  const RIDE = 550; // how long the elevator takes between floors
  const POP = [{ transform: 'scale(.9)' }, { transform: 'scale(1.06)', offset: .55 }, { transform: 'none' }];
  const HOP = [{ transform: 'none' }, { transform: 'translateY(-24%)', offset: .4 }, { transform: 'none' }];
  const SHAKE = [0, -6, 5, -4, 3, 0].map(x => ({ transform: `translateX(${x}px)` }));
  function move(el, frames, options) { if (el && !calm()) return el.animate(frames, { fill: 'backwards', easing: 'ease-out', ...options }); }

  // The part of the state that effects depend on.
  const snapshot = S => S && {
    phase: S.phase, deal: S.round + '/' + S.themes?.[0].title, flipped: S.flipped ?? 0, lives: S.lives,
    order: S.phase === 'debate' ? S.cards.map(c => c.id).join() : '', players: S.players.map(p => p.id),
    done: new Set(S.players.filter(p => p.done).map(p => p.id)), ready: new Set((S.cards ?? []).filter(c => c.ready).map(c => c.id)),
    sent: (S.mine ?? []).filter(c => c.submitted).length, fixed: !!S.fixed, counted: !!S.vote?.closed, final: !!S.vote?.final,
  };
  const floorTops = () => new Map(all('.building .floor > [data-id]:first-child').map(el => [el.dataset.id, el.getBoundingClientRect().top - el.closest('.building').getBoundingClientRect().bottom]));

  // Steel doors that shut over the screen, announce the round, and open on the new number.
  let closing;
  function doors(S) {
    if (calm()) { Sound.play('ding'); return 0; }
    const box = $('doors'), hold = S.mods.length ? 1900 : 1100;
    box.innerHTML = `<i></i><i></i><div class="notice"><b>Round ${S.round}</b>${S.mods.map(m => `<span>${m.name}</span>`).join('')}</div>`;
    box.className = 'on';
    const [left, right, notice] = box.children;
    move(box, [{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
    for (const [el, x] of [[left, '-101%'], [right, '101%']]) move(el, [{ transform: 'none' }, { transform: `translateX(${x})` }], { duration: 650, delay: hold, easing: 'cubic-bezier(.6, 0, .3, 1)', fill: 'both' });
    move(notice, [{ transform: 'scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: 80 });
    all('span', notice).forEach((el, i) => move(el, [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 240, delay: 350 + i * 180 }));
    notice.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: hold, fill: 'forwards' });
    Sound.play('ding'); Sound.play('doors', { delay: hold / 1000 });
    clearTimeout(closing); closing = setTimeout(() => { box.className = ''; box.innerHTML = ''; }, hold + 700);
    return hold + 300;
  }

  // The needle swings up to your number, lighting the bulbs as it passes.
  function sweep(dial, delay) {
    const lit = all('circle[data-lit]', dial), share = +dial.dataset.share, duration = 300 + share * 700;
    lit.forEach((el, i) => move(el, [{ fill: '#3f4da0' }, { fill: '#ffe08a' }], { duration: 90, delay: delay + (i / Math.max(1, lit.length)) * duration }));
    move(dial.querySelector('.needle'), [{ transform: `rotate(${-180 * share}deg)` }, { transform: 'none' }], { duration, delay, easing: 'cubic-bezier(.3, .1, .3, 1.15)' });
  }

  // The floor stays dark, its number spinning, until the elevator gets there.
  function arrive(S, index) {
    const el = document.querySelector('.window.now'), verdict = S.flips[index], snapped = S.lastFlip?.snapped, wait = calm() ? 0 : index ? RIDE : 200;
    if (index) Sound.play('ride');
    Sound.play(snapped ? 'snap' : verdict === 'ok' ? 'ding' : 'near', { delay: wait / 1000, step: index });
    if (!el || !wait) return;
    const { backgroundColor, color } = getComputedStyle(el), n = el.querySelector('.n'), dark = { backgroundColor: '#26327f', color: '#fff' };
    move(el, [dark, { ...dark, offset: .8 }, { backgroundColor, color }], { duration: wait / .8, easing: 'linear' });
    move(n, [{ color: '#fff' }, { color: '#fff', offset: .8 }, { color: getComputedStyle(n).color }], { duration: wait / .8, easing: 'linear' });
    move(n, POP, { duration: 320, delay: wait });
    for (const spoiler of [el.querySelector('.miss, .near'), el.querySelector('.face svg'), $('status')]) move(spoiler, [{ opacity: 0 }, { opacity: 1 }], { duration: 120, delay: wait });
    if (snapped) move(document.querySelector('.tower'), SHAKE, { duration: 420, delay: wait });
    const final = n.textContent, from = index ? S.cards[index - 1].number : S.range.min, to = S.cards[index].number, start = Date.now();
    const spin = setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / wait);
      n.textContent = t < 1 ? signed(Math.round(from + (to - from) * t)) : final;
      if (t === 1) clearInterval(spin);
    }, 40);
  }

  // Goes off again every few seconds for a while, as long as the winning screen is up.
  function fireworks(more = 5) {
    if (calm() || was?.phase !== 'over') return;
    if (more) setTimeout(() => { if (!document.hidden) fireworks(more - 1); }, 6500);
    for (let i = 0; i < 9; i++) {
      const burst = document.createElement('div'), colour = ['#ffe08a', '#ff8d70', '#a4f0bd', '#ffa6cd', '#8dd2fb'][i % 5];
      burst.className = 'burst'; burst.style.cssText = `left:${8 + Math.random() * 84}%;top:${8 + Math.random() * 50}%;color:${colour}`;
      burst.innerHTML = Array.from({ length: 14 }, () => '<b></b>').join('');
      $('sky').append(burst);
      const reach = 60 + Math.random() * 60, delay = 500 + i * 420;
      all('b', burst).forEach((dot, k) => {
        const a = k / 14 * Math.PI * 2, r = reach * (k % 2 ? 1 : .6), x = Math.cos(a) * r, y = Math.sin(a) * r;
        dot.animate([{ transform: 'none', opacity: 0 }, { opacity: 1, offset: .05 }, { transform: `translate(${x}px, ${y}px)`, opacity: 1, offset: .6, easing: 'ease-in' }, { transform: `translate(${x * 1.08}px, ${y * 1.08 + 26}px) scale(.3)`, opacity: 0 }], { duration: 1500, delay, easing: 'cubic-bezier(.1, .7, .3, 1)', fill: 'both' });
      });
      setTimeout(() => burst.remove(), delay + 1600);
    }
  }

  // Once every floor is known, the clues out of place slide out of the tower one at a time and the floors above drop down.
  const lead = 700, pace = out => Math.min(700, 3500 / out); // takeOut in game.js allows for these
  const SLIDE = 380, DROP = 260;
  function takeOut(S, heights) {
    const out = S.flips.flatMap((v, i) => (v === 'miss' ? [i] : [])), step = pace(out.length);
    const floors = all('.building .floor').reverse(), chips = all('.takenout li'), end = lead + step * out.length;
    document.querySelector('.takenout').scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' }); // the tower lands at the bottom
    out.forEach((i, k) => {
      const delay = lead + step * k, height = heights[i], li = floors[i];
      Sound.play('move', { delay: delay / 1000 });
      if (calm() || !height) return;
      const { paddingTop, paddingBottom, borderBottomWidth } = getComputedStyle(floors.find((_, n) => !out.includes(n)));
      move(li.firstElementChild, [{ transform: 'none' }, { transform: 'translateX(-10px)', offset: .25 }, { transform: 'translateX(120%)' }], { duration: SLIDE, delay, easing: 'ease-in', fill: 'both' });
      move(li, [{ height: height + 'px', paddingTop, paddingBottom, borderBottomWidth }, {}], { duration: DROP, delay: delay + SLIDE * .8, easing: 'cubic-bezier(.5, 0, .9, .6)' });
      move(chips[k], [{ transform: 'translateY(-14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, delay: delay + SLIDE });
    });
    floors.filter((_, i) => !out.includes(i)).forEach((li, i) => move(li.firstElementChild, [{ filter: 'none' }, { filter: 'brightness(1.12) saturate(1.8)', offset: .4 }, { filter: 'none' }], { duration: 380, delay: end + 250 + i * 70 }));
    move(document.querySelector('.late'), [{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: snapAt(S) });
    Sound.play('chime', { delay: (end + 250) / 1000 });
    if (S.lastFlip.more) { Sound.play('snap', { delay: snapAt(S) / 1000 }); move(document.querySelector('.tower'), SHAKE, { duration: 420, delay: snapAt(S) }); }
  }
  // Any cables lost on top of those already snapped go when the clue that costs them has dropped out.
  function snapAt(S) {
    const out = S.flips.filter(v => v === 'miss').length;
    return lead + pace(out) * (Math.min(2, out) - 1) + SLIDE;
  }

  let was = null, tops = null, heights = [], shownDial = '', lastTick = '';
  return {
    RIDE,
    // Before the page is redrawn. Returns the number of cables to show for now, so a snap isn't given away early.
    before(S, redraw) {
      if (S?.fixed && was && !was.fixed) heights = all('.building .floor').reverse().map(el => el.offsetHeight);
      tops = was && S && was.phase === 'debate' && S.phase === 'debate' ? floorTops() : null;
      if (was && S?.phase === 'reveal' && S.lives < was.lives && !calm()) { this.lives = was.lives; setTimeout(() => { this.lives = null; redraw(); move(document.querySelector('.cables'), SHAKE, { duration: 400 }); }, S.fixed ? snapAt(S) : RIDE); }
      else if (S?.phase !== 'reveal') this.lives = null;
    },
    lives: null,
    after(S) {
      const old = was, now = was = snapshot(S);
      const board = document.querySelector('.board h1');
      if (board && (!old || !now || old.phase !== now.phase) && this.sign !== (now?.phase ?? 'home')) move(board, [1, .3, 1, .5, 1, 1].map(opacity => ({ opacity })), { duration: 700, delay: 250, easing: 'steps(6)' });
      this.sign = board ? now?.phase ?? 'home' : null;
      if (!now) { shownDial = ''; return; }
      let wait = 0;
      const changed = old && (old.phase !== now.phase || old.deal !== now.deal);

      if (changed) {
        if (now.phase === 'clue') wait = doors(S);
        if (now.phase === 'predict') Sound.play('chime');
        if (now.phase === 'debate') Sound.play('chime');
        if (now.phase === 'reveal') Sound.play('doors');
        if (now.phase === 'debate' || now.phase === 'reveal') all('.building .floor').reverse().forEach((el, i) => move(el, [{ transform: 'translateY(-26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: i * 55 }));
        if (now.phase === 'result') {
          const { flawless, misses, gained } = S.result;
          Sound.play(flawless ? 'good' : misses ? 'bad' : 'chime'); if (gained) Sound.play('repair', { delay: .7 });
          move(document.querySelector('.headline'), POP, { duration: 420 });
          if (gained) move(document.querySelector('.cables'), POP, { duration: 420, delay: 700 });
          if (flawless) all('.building .window').reverse().forEach((el, i) => move(el, [{ filter: 'none' }, { filter: 'brightness(1.12) saturate(1.8)', offset: .4 }, { filter: 'none' }], { duration: 420, delay: 250 + i * 90 }));
        }
        if (now.phase === 'over') {
          Sound.play(S.won ? 'win' : 'lose');
          if (S.won) {
            fireworks(); move(document.querySelector('.headline'), POP, { duration: 500 });
            all('.party li').forEach((el, i) => move(el, [{ transform: 'translateY(-120px)', opacity: 0 }, { transform: 'none', opacity: 1, offset: .6 }, { transform: 'translateY(-14px)', offset: .8 }, { transform: 'none' }], { duration: 650, delay: 500 + i * 110 }));
            all('.suite li').forEach((el, i) => move(el, [{ backgroundColor: '#26327f', color: '#26327f' }, { backgroundColor: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color }], { duration: 200, delay: 900 + i * 350 }));
            all('.medals li').forEach((el, i) => move(el, [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay: 1900 + i * 140 }));
          }
          else move($('main'), [0, 0, 16, -9, 6, -3, 0].map((y, i) => ({ transform: `translateY(${y}px)`, offset: [0, .7, .74, .81, .88, .94, 1][i] })), { duration: 1780 });
        }
      }

      if (now.phase === 'reveal' && old?.phase === 'reveal' && now.flipped > old.flipped) arrive(S, now.flipped - 1);

      if (now.phase === 'reveal' && old?.phase === 'reveal' && now.fixed && !old.fixed) takeOut(S, heights);

      // Clues sliding to their new floors in the debate, for everyone to see.
      if (tops && !changed && old.order !== now.order) {
        Sound.play('move');
        const moved = all('.building .floor > [data-id]:first-child').map(el => ({ row: el.parentElement, by: (tops.get(el.dataset.id) ?? 0) - (el.getBoundingClientRect().top - el.closest('.building').getBoundingClientRect().bottom) })).filter(m => Math.abs(m.by) > 1);
        const furthest = Math.max(...moved.map(m => Math.abs(m.by)));
        for (const { row, by } of moved) {
          const zIndex = Math.abs(by) === furthest ? 2 : 1;
          move(row, [{ transform: `translateY(${by}px)`, zIndex, position: 'relative' }, { transform: 'none', zIndex, position: 'relative' }], { duration: 320, easing: 'cubic-bezier(.3, 0, .2, 1)' });
        }
      }

      // The votes are in: show everyone the winner, wherever they have scrolled to.
      const champion = document.querySelector('.champion');
      if (old && !changed && now.phase === 'over' && now.counted && !old.counted && champion) {
        Sound.play('good');
        champion.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
        for (const el of all('.champion')) { move(el, POP, { duration: 480 }); move(el.querySelector('.face svg'), HOP, { duration: 450, delay: 480 }); }
      }

      const runoff = document.querySelector('.runoff');
      if (old && !changed && now.final && !old.final && runoff) {
        Sound.play('chime');
        runoff.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
        all('.choices .window').forEach((el, i) => move(el, [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: i * 70 }));
      }

      if (old && !changed) {
        const fresh = S.players.filter(p => now.done.has(p.id) && !old.done.has(p.id));
        if (now.phase === 'clue' && now.sent > old.sent) { Sound.play('sent'); move(document.querySelector('.plate'), POP, { duration: 300 }); }
        else if (fresh.length && now.phase !== 'lobby' && now.counted === old.counted && now.final === old.final) Sound.play('clueIn', { step: now.done.size - 1 });
        const crowd = all('#foot .crowd .face svg'), playing = S.players.filter(p => p.playing);
        for (const p of fresh) move(crowd[playing.indexOf(p)], HOP, { duration: 450 });
        for (const id of now.ready) if (!old.ready.has(id)) move(document.querySelector(`.floor [data-id="${CSS.escape(id)}"] .face svg`), HOP, { duration: 450 });
        if (now.phase === 'lobby') {
          const rows = all('#main .player'), joined = now.players.filter(id => !old.players.includes(id));
          if (joined.length) Sound.play('join');
          for (const id of joined) move(rows[now.players.indexOf(id)], [{ transform: 'translateX(-24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320 });
        }
      }

      const dial = now.phase === 'clue' ? document.querySelector('.dial') : null, key = dial ? now.deal + dial.getAttribute('aria-label') : '';
      if (dial && key !== shownDial && old) sweep(dial, wait);
      shownDial = key;
    },
    // The last ten seconds of the clock.
    countdown(seconds, el) {
      const key = was?.phase + was?.deal + seconds;
      if (seconds > 10 || seconds < 1 || key === lastTick) return;
      lastTick = key; Sound.play('tick', { step: seconds <= 3 ? 1 : 0 });
      move(el, [{ transform: 'scale(1.25)' }, { transform: 'none' }], { duration: 350 });
    },
  };
})();
