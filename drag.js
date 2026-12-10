// Drag and drop for list rows (classes, sets, folders) onto folders.
// Works with a mouse (press and drag) and on touch screens (hold for a moment, then drag;
// a quick swipe still scrolls the page). Built on pointer events rather than the browser's
// own drag and drop, which phones barely support.
//
// Drop targets are any element with data-drop-scope and data-drop-path attributes:
// folder rows, and folder links in the breadcrumbs ('' path = the top level).

const Drag = (() => {
  const HOLD_MS = 350;      // touch: how long to hold before the row lifts
  const MOVE_SLOP = 8;      // px of movement that counts as a drag (mouse) or a scroll (touch)
  const EDGE = 70;          // px from the top/bottom of the screen that auto-scrolls

  let active = null;        // the drag in progress
  let suppressUntil = 0;     // ignore clicks until this time (the click that ends a drag)

  // A tap right after a drop must not also open the row.
  document.addEventListener('click', e => {
    if (Date.now() > suppressUntil) return;
    e.preventDefault();
    e.stopPropagation();
    suppressUntil = 0;
  }, true);

  // A new press means the user moved on: don't swallow its click.
  document.addEventListener('pointerdown', () => { suppressUntil = 0; }, true);

  // While a row is being dragged on a phone, stop the page from scrolling under the finger.
  document.addEventListener('touchmove', e => { if (active && active.dragging) e.preventDefault(); }, { passive: false });

  function targetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const t = el && el.closest('[data-drop-scope]');
    if (!t || t.dataset.dropScope !== active.item.scope) return null;
    return active.item.canDrop(t.dataset.dropPath) ? t : null;
  }

  function setTarget(t) {
    if (active.target === t) return;
    if (active.target) active.target.classList.remove('drop-target');
    active.target = t;
    if (t) t.classList.add('drop-target');
  }

  function lift() {
    active.dragging = true;
    clearTimeout(active.timer);
    const { li, item } = active;
    li.classList.add('dragging');
    document.body.classList.add('is-dragging');
    active.ghost = h('div', { className: 'drag-ghost' }, item.label);
    document.body.append(active.ghost);
    moveGhost();
    if (navigator.vibrate) navigator.vibrate(10);
    autoScroll();
  }

  function moveGhost() {
    active.ghost.style.transform = `translate(${active.x + 12}px, ${active.y - 22}px)`;
  }

  // Scroll the page while the finger/mouse is near the top or bottom edge.
  function autoScroll() {
    if (!active || !active.dragging) return;
    const { y } = active;
    const speed = y < EDGE ? -(EDGE - y) / 4 : y > innerHeight - EDGE ? (y - (innerHeight - EDGE)) / 4 : 0;
    if (speed) {
      scrollBy(0, speed);
      setTarget(targetAt(active.x, active.y));
    }
    requestAnimationFrame(autoScroll);
  }

  function onMove(e) {
    if (!active || e.pointerId !== active.id) return;
    active.x = e.clientX;
    active.y = e.clientY;
    const moved = Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > MOVE_SLOP;
    if (!active.dragging) {
      if (!moved) return;
      if (active.touch) { finish(); return; } // moved before the hold finished: it's a scroll
      lift();
    }
    e.preventDefault();
    moveGhost();
    setTarget(targetAt(e.clientX, e.clientY));
  }

  function onUp(e) {
    if (!active || e.pointerId !== active.id) return;
    const { dragging, target, item } = active;
    finish();
    if (!dragging) return;
    suppressUntil = Date.now() + 500;
    if (target) item.drop(target.dataset.dropPath);
  }

  function finish() {
    if (!active) return;
    clearTimeout(active.timer);
    if (active.target) active.target.classList.remove('drop-target');
    active.li.classList.remove('dragging');
    if (active.ghost) active.ghost.remove();
    document.body.classList.remove('is-dragging');
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', finish);
    active = null;
  }

  // Make a row draggable.
  //   item: {scope, label, canDrop(path) -> bool, drop(path)}
  function draggable(li, item) {
    li.classList.add('draggable');
    li.addEventListener('contextmenu', e => { if (active) e.preventDefault(); });
    li.addEventListener('pointerdown', e => {
      if (active || e.button !== 0 || e.target.closest('.more')) return;
      active = {
        li, item, id: e.pointerId, touch: e.pointerType !== 'mouse',
        startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
        dragging: false, target: null, ghost: null, timer: null,
      };
      if (active.touch) active.timer = setTimeout(() => { if (active && !active.dragging) lift(); }, HOLD_MS);
      addEventListener('pointermove', onMove, { passive: false });
      addEventListener('pointerup', onUp);
      addEventListener('pointercancel', finish);
    });
  }

  // Mark an element as a place things can be dropped.
  function dropTarget(el, scope, path) {
    el.dataset.dropScope = scope;
    el.dataset.dropPath = path;
    return el;
  }

  return { draggable, dropTarget };
})();
