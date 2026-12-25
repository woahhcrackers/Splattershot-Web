// the web settings window, which replaces the engine's own F1 menu
import { scancode } from './input.js';
const onOff = [['1', 'On'], ['0', 'Off']];
const fewThreads = (globalThis.navigator?.hardwareConcurrency ?? 8) <= 4;
// [key, label, web default, options, needs restart]
export const GROUPS = {
  Display: [
    ['SPLATTERSHOT_DYNRES', 'Resolution', '1', [['0', 'Always full'], ['1', 'Game decides'], ['2', 'Lowest (faster)']]],
    ['SPLATTERSHOT_HANDHELD', 'Console mode', '1', [['0', 'Docked'], ['1', 'Handheld (faster)']], true],
  ],
  Speed: [
    ['SPLATTERSHOT_PLAZA60', 'Square frame rate', '0', [['0', '30 (original)'], ['1', '60 (experimental)']]],
    ['SPLATTERSHOT_GAME30', 'Game frame rate', fewThreads ? '1' : '0', [['0', '60 (original)'], ['auto', 'Automatic (drops to 30)'], ['1', '30 (slow devices)']]],
    ['SPLATTERSHOT_INTERPOLATION', 'In-between frames', '0', [['0', 'Off'], ['144', 'On (smoother, more GPU work)']]],
    ['SPLATTERSHOT_DIRECT_GEOMETRY', 'GPU reads models', '0', onOff],
    ['SPLATTERSHOT_PREPARE', 'Prepare all graphics once', '0', [['0', 'Off'], ['1', 'At the next start (1 to 10 minutes)']], true],
    ['SPLATTERSHOT_FAST_GPU', 'Skip GPU checks', '1', onOff, true],
  ],
  Sound: [
    ['SPLATTERSHOT_VOLUME', 'Volume', '1', [['0', 'Mute'], ['0.25', '25 %'], ['0.5', '50 %'], ['0.75', '75 %'], ['1', '100 %'], ['1.5', '150 %']]],
  ],
  Controls: [
    ['SPLATTERSHOT_MOUSE_SENS', 'Mouse sensitivity', '2', ['0.25', '0.5', '0.75', '1', '1.25', '1.5', '1.75', '2', '2.5', '3', '3.5', '4', '5', '6', '8', '10'].map((v) => [v, v])],
    ['SPLATTERSHOT_MOUSE_YSCALE', 'Mouse up / down', '1', [['0.6', '60 %'], ['0.8', '80 %'], ['1', 'Same as left / right'], ['1.2', '120 %']]],
    ['SPLATTERSHOT_MOUSE_INVERT', 'Invert mouse', '0', onOff],
    ['SPLATTERSHOT_GYRO', 'Motion controls', '1', onOff],
    ['SPLATTERSHOT_STICK_GYRO_SPEED', 'Stick aim up / down', '0.35', [['0.2', 'Slow'], ['0.35', 'Normal'], ['0.5', 'Fast'], ['0.7', 'Faster']]],
    ['SPLATTERSHOT_STICK_GYRO_INVERT', 'Invert stick aim', '0', onOff],
    ['SPLATTERSHOT_PAD_LABELS', 'Face buttons', '0', [['0', 'By position'], ['1', 'By letter']]],
  ],
  Game: [
    ['SPLATTERSHOT_LANG', 'Language', 'en-GB', [['en-GB', 'English'], ['fr', 'Français'], ['de', 'Deutsch'], ['it', 'Italiano'], ['es', 'Español'], ['nl', 'Nederlands'], ['ru', 'Русский']], true],
  ],
};
const ITEMS = Object.values(GROUPS).flat();

// keys: action -> up to two KeyboardEvent codes (or MouseLeft / MouseMiddle / MouseRight); the engine reads them as SPLATTERSHOT_KEYMAP
export const KEYS = {
  MoveUp: ['Move forward', ['KeyW']], MoveDown: ['Move back', ['KeyS']], MoveLeft: ['Move left', ['KeyA']], MoveRight: ['Move right', ['KeyD']],
  B: ['Jump (B)', ['Space']], ZL: ['Squid / dive (ZL)', ['ShiftLeft', 'ShiftRight']], ZR: ['Fire (ZR)', ['MouseLeft']], R: ['Bomb (R)', ['KeyE', 'MouseRight']],
  L: ['Sub / L', ['KeyQ']], X: ['CQ-80 / map (X)', ['KeyF']], A: ['Confirm (A)', ['Enter']], Y: ['Y', []],
  LS: ['Left stick click', ['KeyV']], RS: ['Right stick click', ['KeyG']], Plus: ['Plus (+)', ['Escape']], Minus: ['Minus (-)', ['KeyM']],
  Up: ['D-pad up', ['ArrowUp']], Down: ['D-pad down', ['ArrowDown']], Left: ['D-pad left', ['ArrowLeft']], Right: ['D-pad right', ['ArrowRight']],
};
// only known actions with up to two known keys survive a stale or hand-edited store
export function cleanKeys(stored) {
  const ok = (c) => typeof c === 'string' && scancode(c) > 0;
  return Object.fromEntries(Object.keys(KEYS).flatMap((a) => (Array.isArray(stored?.[a]) && stored[a].length <= 2 && stored[a].every(ok) ? [[a, stored[a]]] : [])));
}
export function keymap(stored) {
  const now = cleanKeys(stored);
  return Object.entries(KEYS).map(([a, [, def]]) => `${a}=${(now[a] ?? def).map(scancode).join('+') || 0}`).join(',');
}
const loadKeys = () => { try { return cleanKeys(JSON.parse(localStorage.getItem('splat.keys'))); } catch { return {}; } };
const keyName = (c) => (c ? c.replace(/^(Key|Digit)/, '').replace(/^Mouse(\w+)$/, '$1 click') : '-');

// only listed values survive, so a stale or hand-edited store cannot reach the engine
export function clean(stored) {
  return Object.fromEntries(ITEMS.flatMap(([k, , , opts]) => (opts.some(([v]) => v === stored?.[k]) ? [[k, stored[k]]] : [])));
}
function load() {
  try { return clean(JSON.parse(localStorage.getItem('splat.settings'))); } catch { return {}; }
}
export function engineEnv() {
  const env = { SPLATTERSHOT_LANG: 'en-GB', ...load(), SPLATTERSHOT_KEYMAP: keymap(loadKeys()), SPLATTERSHOT_GFX_MENU: '0' };
  // the engine reads mere presence of this one as "on"
  if (env.SPLATTERSHOT_PAD_LABELS === '0') delete env.SPLATTERSHOT_PAD_LABELS;
  return env;
}

export function initSettings(engine) {
  const $ = (q) => document.querySelector(q), box = $('#settings');
  const apply = (k, v) => engine()?.ccall?.('rt_web_setting', null, ['string', 'string'], [k, v]);
  // click a key button, then press the key (or click a mouse button); Esc cancels, Backspace clears
  let listening = null;
  const setKey = (action, slot, code) => {
    const all = loadKeys(), cur = [...(all[action] ?? KEYS[action][1])];
    cur[slot] = code;
    all[action] = cur.filter(Boolean);
    localStorage.setItem('splat.keys', JSON.stringify(all));
    apply('SPLATTERSHOT_KEYMAP', keymap(all));
    listening = null;
    draw();
  };
  addEventListener('keydown', (e) => {
    if (!listening || e.code === 'F1') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { listening = null; draw(); } else setKey(...listening, e.code === 'Backspace' ? '' : e.code);
  }, true);
  box.addEventListener('mousedown', (e) => {
    if (!listening || e.target.closest('button')?.dataset.key !== listening.join()) return;
    e.preventDefault();
    if (e.button <= 2) setKey(...listening, ['MouseLeft', 'MouseMiddle', 'MouseRight'][e.button]);
  });
  box.addEventListener('contextmenu', (e) => { if (listening) e.preventDefault(); });
  function drawKeys() {
    const h = document.createElement('h3'), mine = loadKeys();
    h.textContent = 'Keys';
    return [h, ...Object.entries(KEYS).map(([a, [label, def]]) => {
      const l = document.createElement('label'), codes = mine[a] ?? def, row = document.createElement('span');
      l.textContent = label;
      for (const slot of [0, 1]) {
        const b = document.createElement('button');
        b.textContent = listening?.[0] === a && listening[1] === slot ? 'press a key…' : keyName(codes[slot]);
        b.dataset.key = [a, slot].join();
        b.onclick = () => { listening = [a, slot]; draw(); };
        row.append(b);
      }
      l.append(row);
      return l;
    })];
  }
  function draw() {
    const now = load();
    $('#options').replaceChildren(...Object.entries(GROUPS).flatMap(([name, items]) => {
      const h = document.createElement('h3');
      h.textContent = name;
      return [h, ...items.map(([k, label, def, opts, restart]) => {
        const l = document.createElement('label'), s = document.createElement('select');
        l.textContent = label + (restart ? ' ↻' : '');
        s.append(...opts.map(([v, n]) => new Option(n, v)));
        s.value = now[k] ?? def;
        s.onchange = () => {
          localStorage.setItem('splat.settings', JSON.stringify({ ...load(), [k]: s.value }));
          if (!restart) apply(k, s.value);
        };
        l.append(s);
        return l;
      })];
    }), ...drawKeys());
  }
  function open() {
    if (box.open) return;
    draw();
    $('#s-quit').hidden = $('#restart-note').hidden = $('#game').hidden;
    document.exitPointerLock?.();
    // lets go of anything still held in the game
    dispatchEvent(new Event('blur'));
    box.showModal();
  }
  $('#s-close').onclick = () => box.close();
  $('#s-reset').onclick = () => {
    localStorage.removeItem('splat.settings');
    localStorage.removeItem('splat.keys');
    apply('SPLATTERSHOT_KEYMAP', keymap({}));
    for (const [k, , def, , restart] of ITEMS) if (!restart) apply(k, def);
    draw();
  };
  $('#s-full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  $('#s-quit').onclick = () => location.reload();

  let f = false;
  addEventListener('keyup', (e) => { if (e.code === 'KeyF') f = false; }, true);
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyF') f = true;
    if (e.code !== 'F1' && !(f && e.code === 'Digit1')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) box.open ? box.close() : open();
  }, true);

  // controller: both sticks clicked toggles, d-pad moves and changes, A presses, B closes
  let was = [];
  const pad = () => {
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.mapping === 'standard');
    const now = g?.buttons.map((b) => b.pressed) ?? [], hit = (i) => now[i] && !was[i];
    if (now[10] && now[11] && !(was[10] && was[11])) box.open ? box.close() : open();
    else if (box.open) {
      const all = [...box.querySelectorAll('select,button')].filter((el) => !el.hidden);
      const at = all.indexOf(document.activeElement), el = all[at];
      const move = hit(13) ? 1 : hit(12) ? -1 : 0, turn = hit(15) ? 1 : hit(14) ? -1 : 0;
      if (move) all[(at + move + all.length) % all.length].focus();
      if (turn && el?.options) { el.selectedIndex = (el.selectedIndex + turn + el.length) % el.length; el.onchange(); }
      if (hit(0) && el?.tagName === 'BUTTON') el.click();
      if (hit(1)) box.close();
    }
    was = now;
    requestAnimationFrame(pad);
  };
  pad();
  return open;
}
