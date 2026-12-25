// keyboard, mouse and gamepad for the engine; the key-to-button mapping stays in the engine, same as pc
const named = { Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Space: 44, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82,
  ControlLeft: 224, ShiftLeft: 225, ControlRight: 228, ShiftRight: 229, MouseLeft: 1001, MouseMiddle: 1002, MouseRight: 1003 };
// KeyboardEvent.code (or a mouse button name) -> the engine's key number: SDL scancode, 1001..1003 for the mouse
export const scancode = (c) => named[c]
  ?? (/^Key[A-Z]$/.test(c) ? c.charCodeAt(3) - 61 : /^Digit\d$/.test(c) ? 30 + ((+c[5] + 9) % 10) : /^F([1-9]|1[0-2])$/.test(c) ? 57 + +c.slice(1) : 0);

export function splattershotInput(m, canvas, touch) {
  const key = (down) => (e) => {
    // the browser keeps its own shortcuts
    if (down && (e.code === 'F11' || e.code === 'F12' || e.metaKey)) return;
    const sc = scancode(e.code);
    // the settings window needs its own keys
    if (!sc || (down && document.querySelector('#settings').open)) return;
    if (!(e.ctrlKey && e.shiftKey)) e.preventDefault();
    m._rt_web_key(sc, down);
  };
  addEventListener('keydown', key(1));
  addEventListener('keyup', key(0));
  // e.buttons bits; only real presses and releases change it, a move that reports nothing held must not stop the gun
  let held = 0;
  addEventListener('blur', () => { held = 0; for (let sc = 1; sc < 232; sc++) m._rt_web_key(sc, 0); });

  const mouse = (e) => {
    const r = canvas.getBoundingClientRect();
    const aim = document.pointerLockElement === canvas;
    m._rt_web_mouse((e.clientX - r.left) * 1280 / r.width, (e.clientY - r.top) * 720 / r.height, aim ? e.movementX : 0, aim ? e.movementY : 0, held);
  };
  const bit = (e) => [1, 4, 2][e.button] ?? 0;
  canvas.addEventListener('mousemove', mouse);
  canvas.addEventListener('mousedown', (e) => { e.preventDefault(); held |= bit(e); mouse(e); });
  addEventListener('mouseup', (e) => { held &= ~bit(e); mouse(e); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // raw counts where the browser has them, so the system's mouse acceleration stays out of the aim
  canvas.addEventListener('click', async () => {
    if (document.pointerLockElement === canvas) return;
    try { await canvas.requestPointerLock?.({ unadjustedMovement: true }); }
    catch (e) { if (e.name === 'NotSupportedError') canvas.requestPointerLock(); }
  });

  // standard-mapping index -> switch button bit, by position
  const bits = [1, 0, 3, 2, 6, 7, 8, 9, 11, 10, 4, 5, 13, 15, 12, 14];
  const poll = () => {
    if (document.querySelector('#settings').open) m._rt_web_pad(0, 0, 0, 0, 0);
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.mapping === 'standard');
    if (g && !document.querySelector('#settings').open) {
      const b = bits.reduce((v, bit, i) => (g.buttons[i]?.pressed ? v | (1 << bit) : v), 0);
      const axis = (i, sign) => (Math.abs(g.axes[i]) > 0.12 ? Math.round(g.axes[i] * 32767 * sign) : 0);
      const sticks = [axis(0, 1), axis(1, -1), axis(2, 1), axis(3, -1)];
      if (b || sticks.some(Boolean)) touch?.();
      m._rt_web_pad(b, ...sticks);
    }
    requestAnimationFrame(poll);
  };
  poll();
}
