// ------------------------------------------------------------------
//  Swipeable rows, like Mail and Gmail: drag a row sideways to reveal an
//  action underneath, let go past the line to do it.
//
//  In a view:
//    swipeable(rowHTML, {
//      id: item.id,                                    // passed to the action as el.dataset.id
//      right: { action: 'done', label: 'Done', icon: '<svg…>', color: '#2f855a' },          // swipe left → right
//      left:  { action: 'skip', label: 'Not today', icon: '<svg…>', color: '#64748b', away: true },
//    })
//  `away: true` slides the row off the screen before running the action (for things that leave the
//  list); without it the row springs back (for things you can do again and again).
//  The row inside keeps working as a normal tap. Tapping never triggers a swipe, and a swipe never
//  triggers a tap. Vertical scrolling is left alone.
//  Actions are the same `actions` passed to startApp(); they get (wrapperEl, event).
// ------------------------------------------------------------------
import { esc } from './util.js';

const ARM = 0.3;          // fraction of the row's width to drag past before letting go does the action
const FLICK = 0.5;        // px per ms: a quick flick past a third of the way also counts
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Wraps a row's HTML so it can be swiped. Leave out `left` or `right` for one direction only. */
export function swipeable(inner, { id = '', right = null, left = null, cls = '' } = {}) {
  const side = (o, dir) => o ? `<span class="swipe-act ${dir}" style="--swipe:${esc(o.color || '#2f855a')}" aria-hidden="true">
      <span class="swipe-icon">${o.icon || ''}</span><b>${esc(o.label || '')}</b></span>` : '';
  const data = [
    right ? `data-swipe-right="${esc(right.action)}"${right.away ? ' data-away-right="1"' : ''}` : '',
    left ? `data-swipe-left="${esc(left.action)}"${left.away ? ' data-away-left="1"' : ''}` : '',
  ].join(' ');
  return `<div class="swipe ${cls}" data-id="${esc(id)}" ${data}>
    <div class="swipe-under">${side(right, 'right')}${side(left, 'left')}</div>
    <div class="swipe-top">${inner}</div></div>`;
}

/** Called once by core/framework.js with its action runner. */
export function wireSwipes(run) {
  let s = null;

  const swallowNextClick = () => {
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    document.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 400);
  };
  const settle = (top, x, ms, then) => {
    top.style.transition = reduce() ? 'none' : `transform ${ms}ms cubic-bezier(.2,.9,.25,1.1)`;
    top.style.transform = x ? `translate3d(${x}px,0,0)` : '';
    setTimeout(then || (() => {}), reduce() ? 0 : ms);
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || s) return;
    const top = e.target.closest('.swipe-top');
    if (!top) return;
    const wrap = top.parentElement;
    s = { wrap, top, id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), dx: 0, mode: null, w: wrap.offsetWidth || 320, armed: false };
  }, { passive: true });

  document.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.mode) {
      if (Math.hypot(dx, dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx) * 0.8) { s = null; return; }   // it's a scroll, leave it be
      s.mode = 'swipe';
      try { s.top.setPointerCapture(e.pointerId); } catch {}
      s.wrap.classList.add('swiping');
      s.top.style.transition = 'none';
    }
    const dir = dx > 0 ? 'right' : 'left';
    const allowed = !!s.wrap.dataset[dir === 'right' ? 'swipeRight' : 'swipeLeft'];
    // Follow the finger; resist a direction that does nothing, and ease off past the line
    let x = allowed ? dx : dx / 5;
    const max = s.w * 0.75;
    if (Math.abs(x) > max) x = Math.sign(x) * (max + (Math.abs(x) - max) / 3);
    s.dx = dx;
    s.top.style.transform = `translate3d(${x}px,0,0)`;
    s.wrap.dataset.dir = dir;
    const armed = allowed && Math.abs(dx) > s.w * ARM;
    if (armed !== s.armed) {
      s.armed = armed;
      s.wrap.classList.toggle('armed', armed);
      if (armed) try { navigator.vibrate?.(8); } catch {}
    }
  }, { passive: true });

  const end = (e) => {
    if (!s || e.pointerId !== s.id) return;
    const { wrap, top, dx, mode, w } = s;
    const speed = Math.abs(dx) / Math.max(1, performance.now() - s.t0);
    const dir = dx > 0 ? 'right' : 'left';
    const action = wrap.dataset[dir === 'right' ? 'swipeRight' : 'swipeLeft'];
    const go = action && (s.armed || (speed > FLICK && Math.abs(dx) > w / 3)) && e.type !== 'pointercancel';
    s = null;
    if (!mode) return;
    swallowNextClick();
    wrap.classList.remove('swiping');
    if (!go) { wrap.classList.remove('armed'); return settle(top, 0, 260); }
    wrap.classList.add('armed', 'went');
    const away = wrap.dataset[dir === 'right' ? 'awayRight' : 'awayLeft'];
    if (away) {
      // Slide off, fold the gap, then do it (the list redraws without the row)
      settle(top, Math.sign(dx) * (w + 40), 200, () => {
        wrap.style.height = `${wrap.offsetHeight}px`;
        requestAnimationFrame(() => { wrap.classList.add('folding'); wrap.style.height = '0px'; });
        setTimeout(() => run(action, wrap, e), reduce() ? 0 : 180);
      });
    } else {
      settle(top, 0, 300, () => { wrap.classList.remove('armed', 'went'); run(action, wrap, e); });
    }
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
}
