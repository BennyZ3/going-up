// Player faces, ported from Court of Words. Shared by the server (which checks looks) and the phone page (which draws them).
const Avatar = (() => {
  const options = {
    colour: ['gold', 'lilac', 'coral', 'mint', 'blue', 'pink'],
    shape: ['arch', 'circle', 'square'],
    expression: ['smile', 'wink', 'smirk', 'surprised', 'sleepy', 'cheeky'],
    accessory: ['none', 'glasses', 'monocle', 'moustache', 'jester', 'bowtie', 'flower'],
  };
  const each = pick => Object.fromEntries(Object.entries(options).map(([key, list]) => [key, pick(list, key)]));
  const randomLook = (rng = Math.random) => each(list => list[Math.floor(rng() * list.length)]);
  // Anything a phone sends that isn't a known option falls back to the first one.
  const cleanLook = look => each((list, key) => (list.includes(look?.[key]) ? look[key] : list[0]));

  const ink = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
  const line = (d, width = 2) => `<path ${ink} stroke-width="${width}" d="${d}"/>`;
  const eye = (x, rx = 1.7, ry = 2.6) => `<ellipse cx="${x}" cy="12" rx="${rx}" ry="${ry}" fill="currentColor"/>`;
  const eyes = eye(10.5) + eye(19.5);
  const smile = line('M9.5 18.5a6.2 5 0 0 0 11 0');
  // Every face is drawn on the same 30-unit square, so it stays centred at any size.
  const faces = {
    smile: eyes + smile,
    wink: eye(10.5) + line('M17.2 13q2.3-2.8 4.6 0') + smile,
    smirk: eyes + line('M17.3 7.6l4.4-1', 1.6) + line('M10.5 20.6q6 1 9-2.6'),
    surprised: eye(10.5, 2, 3) + eye(19.5, 2, 3) + '<ellipse cx="15" cy="20.8" rx="2.5" ry="3.1" fill="currentColor"/>',
    sleepy: '<path d="M7.9 11.8h5.2a2.6 2.6 0 0 1-5.2 0zM16.9 11.8h5.2a2.6 2.6 0 0 1-5.2 0z" fill="currentColor"/>' + line('M12.3 20.2q2.7 1.4 5.4 0'),
    cheeky: eyes + '<path d="M13.4 20.6h5.2v2.6a2.6 2.6 0 0 1-5.2 0z" fill="#e2476b"/>' + line('M9.5 19q5.5 3 11 0'),
    // Moods: reactions to the game, shown in place of the expression a player chose.
    focused: eye(10.5, 1.7, 2) + eye(19.5, 1.7, 2) + line('M8 7.6l4.4 1.6M22 7.6l-4.4 1.6M12 20.4h6', 1.8),
    delighted: line('M8.2 13q2.3-3.8 4.6 0M17.2 13q2.3-3.8 4.6 0') + '<path d="M8.8 17h12.4a6.2 6.4 0 0 1-12.4 0z" fill="currentColor"/>',
    asleep: line('M8.2 12q2.3 2.6 4.6 0M17.2 12q2.3 2.6 4.6 0M13.5 20h3') + '<path fill="none" stroke="#f3f7ef" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M26-2h4l-4 4.5h4"/>',
  };
  const outline = (width = 1.2) => `stroke="#0b1412" stroke-width="${width}" stroke-linejoin="round"`;
  const lens = x => `<circle cx="${x}" cy="12" r="4" fill="#ffffff66"/>`;
  const accessories = {
    none: '',
    glasses: `<g ${ink} stroke-width="1.4">${lens(10.5)}${lens(19.5)}<path d="M14.4 11.4q.6-.5 1.2 0M6.5 11.2L3 10.2M23.5 11.2l3.5-1"/></g>`,
    monocle: `<g ${ink} stroke-width="1.4"><circle cx="19.5" cy="12" r="4.4" fill="#ffffff66"/><path stroke-width="1" d="M23.3 14.4q2.6 4.8.4 11.2"/></g>`,
    moustache: '<path d="M15 15.8c-1.7-1.5-4-1-5 .4-.8 1.1-2.2 1.3-3.2.5.4 2.2 2.8 3 4.9 2.3 1.5-.5 2.6-1.2 3.3-1.9.7.7 1.8 1.4 3.3 1.9 2.1.7 4.5-.1 4.9-2.3-1 .8-2.4.6-3.2-.5-1-1.4-3.3-1.9-5-.4z" fill="#5b3420"/>',
    jester: `<g ${outline()}><path d="M15 4.6V-7.5C11.5-6.5 10-4 9.6-2.2 5-5.5 0-3.5-.8 1.8 2 0 4.6 1.6 5.4 5.2 8.5 4.4 12 4.4 15 4.6z" fill="#e2476b"/><path d="M15 4.6V-7.5C18.5-6.5 20-4 20.4-2.2 25-5.5 30-3.5 30.8 1.8 28 0 25.4 1.6 24.6 5.2 21.5 4.4 18 4.4 15 4.6z" fill="#3fb6e8"/><circle cx="-.8" cy="2.6" r="1.7" fill="#ffda5b"/><circle cx="15" cy="-7.5" r="1.7" fill="#ffda5b"/><circle cx="30.8" cy="2.6" r="1.7" fill="#ffda5b"/></g>`,
    bowtie: `<g ${outline()}><path d="M15 28l-6.5-3.2v6.4zM15 28l6.5-3.2v6.4z" fill="#e2476b"/><circle cx="15" cy="28" r="1.7" fill="#e2476b"/></g>`,
    flower: `<g ${outline(0.9)}>${[0, 72, 144, 216, 288].map(turn => `<circle cx="4" cy="2.2" r="2.3" fill="#fffef0" transform="rotate(${turn} 4 5)"/>`).join('')}<circle cx="4" cy="5" r="1.8" fill="#ffb02e"/></g>`,
  };
  const crown = '<path d="M7.5 4.2L6.2-5.2l5 3.6L15-7.2l3.8 5.6 5-3.6-1.3 9.4z" fill="#ffda5b" stroke="#0b1412" stroke-width="1.5" stroke-linejoin="round"/>';

  function draw(look, { mood, crowned = false, large = false } = {}) {
    const l = cleanLook(look);
    // There is only room for one thing on top, and the crown matters most.
    const extra = crowned && l.accessory === 'jester' ? '' : accessories[l.accessory];
    return `<span class="face face-${l.colour} face-${l.shape}${large ? ' face-large' : ''}"${mood ? ` data-mood="${mood}"` : ''} aria-hidden="true"><svg viewBox="0 0 30 30">${faces[mood] ?? faces[l.expression]}${extra}${crowned ? crown : ''}</svg></span>`;
  }
  return { options, randomLook, cleanLook, draw };
})();
if (typeof module !== 'undefined') module.exports = Avatar;
