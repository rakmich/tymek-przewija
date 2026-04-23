// Infinite circular scroller.
// Virtualized: renders a ring buffer of DOM nodes that wraps seamlessly.
// Tracks velocity for audio engine; reports centered item changes.

import { setVelocity, tickClick, playItemSound } from './audio.js';

const ITEM_GAP = 40;         // px between items (visual breathing room)
const VISIBLE_RING = 7;      // odd number; items rendered around viewport
const VEL_SAMPLES = 6;

export class Scroller {
  constructor(el, track) {
    this.el = el;
    this.track = track;
    this.items = [];
    this.nodes = [];
    this.itemH = 0;
    this.vh = 0;
    this.offset = 0;               // virtual scroll position (px, wraps)
    this.totalHeight = 0;          // items.length * rowH
    this.rowH = 0;                 // itemH + gap
    this.lastCenterIndex = -1;

    // Velocity tracking
    this.velSamples = [];
    this.lastTouchY = 0;
    this.dragging = false;
    this.pointerActive = null;     // pointer id of primary
    this.rafId = null;

    // Inertia
    this.velocity = 0;             // px/sec
    this.lastFrameTs = 0;
    this.frictionPerFrame = 0.8725; // per-frame multiplier at 60fps; higher = longer spin
    this.minFriction = 0.001;

    // Multi-touch tracking: map of pointerId -> last clientY.
    // Drag uses whichever pointer is currently "primary"; when primary lifts,
    // we transfer to another active pointer so multi-finger scrolling is seamless.
    this.pointers = new Map();

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._frame = this._frame.bind(this);

    this._attach();
  }

  _attach() {
    this.el.addEventListener('pointerdown', this._onPointerDown, { passive: false });
    window.addEventListener('pointermove', this._onPointerMove, { passive: false });
    window.addEventListener('pointerup', this._onPointerUp, { passive: false });
    window.addEventListener('pointercancel', this._onPointerUp, { passive: false });
    this.el.addEventListener('wheel', this._onWheel, { passive: false });
    // Block browser gestures (pinch-zoom etc.) but allow multi-touch pointer events through.
    // `touch-action: none` on .scroller handles pinch/zoom; we only need to kill iOS gestures.
    this.el.addEventListener('gesturestart', (e) => e.preventDefault());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setItems(items) {
    this.items = items.slice();
    this.offset = 0;
    this.lastCenterIndex = -1;
    this._buildNodes();
    this._layout();
    this._render(true);
    if (!this.rafId) this.rafId = requestAnimationFrame(this._frame);
  }

  _buildNodes() {
    this.track.innerHTML = '';
    this.nodes = [];
    const count = Math.min(VISIBLE_RING, Math.max(3, this.items.length));
    for (let i = 0; i < count; i++) {
      const node = document.createElement('div');
      node.className = 'item';
      const inner = document.createElement('div');
      inner.className = 'item-inner';
      node.appendChild(inner);
      this.track.appendChild(node);
      this.nodes.push({ node, inner, itemIndex: -1 });
    }
  }

  _layout() {
    this.vh = this.el.clientHeight || window.innerHeight;
    // Read actual card height from DOM so JS matches CSS sizing exactly
    const measured = this.nodes[0]?.node.getBoundingClientRect().height;
    this.itemH = measured && measured > 0 ? measured : Math.round(this.vh * 0.8);
    this.rowH = this.itemH + ITEM_GAP;
    this.totalHeight = this.rowH * this.items.length;
  }

  _wrap(x) {
    const n = this.totalHeight;
    if (n <= 0) return 0;
    return ((x % n) + n) % n;
  }

  _render(force = false) {
    if (this.items.length === 0) return;
    const vh = this.vh;
    const topEdge = -this.offset; // where item 0's top is currently
    const centerY = vh / 2;

    // Which virtual item is at center?
    const centerVirtual = this.offset + centerY;
    const centerIndex = Math.floor(centerVirtual / this.rowH) % this.items.length;
    const ci = ((centerIndex % this.items.length) + this.items.length) % this.items.length;

    // Place each node around the centered item (ring half above, half below)
    const half = Math.floor(this.nodes.length / 2);
    for (let k = 0; k < this.nodes.length; k++) {
      const delta = k - half;                  // -half .. +half
      const idx = ((ci + delta) % this.items.length + this.items.length) % this.items.length;
      const virtualItemIndex = Math.floor(centerVirtual / this.rowH) + delta;
      const y = virtualItemIndex * this.rowH - this.offset - (this.itemH / 2) + (vh / 2);
      const rec = this.nodes[k];
      if (rec.itemIndex !== idx || force) {
        this._paint(rec, this.items[idx]);
        rec.itemIndex = idx;
      }
      rec.node.style.transform = `translate3d(-50%, ${y}px, 0)`;
    }

    if (ci !== this.lastCenterIndex) {
      this.lastCenterIndex = ci;
      this._onCenterChanged(this.items[ci]);
    }
  }

  _paint(rec, item) {
    const inner = rec.inner;
    inner.style.backgroundImage = '';
    inner.textContent = '';
    if (item.imageUrl) {
      inner.style.backgroundImage = `url("${item.imageUrl}")`;
    } else if (item.emoji) {
      inner.textContent = item.emoji;
    }
    rec.node.setAttribute('aria-label', item.label || '');
  }

  _onCenterChanged(item) {
    // Only play the slow sound if velocity is gentle
    if (Math.abs(this.velocity) < 600) {
      playItemSound(item);
    }
    this.el.dispatchEvent(new CustomEvent('center-change', { detail: { item } }));
  }

  _onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.pointers.set(e.pointerId, e.clientY);
    // First pointer starts the drag; additional fingers are just tracked so that
    // when the primary one lifts, we can seamlessly hand off drag to another.
    if (this.pointerActive === null) {
      this.pointerActive = e.pointerId;
      this.dragging = true;
      this.lastTouchY = e.clientY;
      this.velSamples = [{ y: e.clientY, t: performance.now() }];
      this.velocity = 0;
      this.el.setPointerCapture?.(e.pointerId);
    }
  }

  _onPointerMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, e.clientY);
    if (!this.dragging || e.pointerId !== this.pointerActive) return;
    e.preventDefault();
    const dy = e.clientY - this.lastTouchY;
    this.lastTouchY = e.clientY;
    this.offset = this._wrap(this.offset - dy);
    this.velSamples.push({ y: e.clientY, t: performance.now() });
    if (this.velSamples.length > VEL_SAMPLES) this.velSamples.shift();
    this._render();
  }

  _onPointerUp(e) {
    const wasPrimary = e.pointerId === this.pointerActive;
    this.pointers.delete(e.pointerId);
    if (!wasPrimary) return;

    // Hand off drag to another tracked pointer if any remain.
    if (this.pointers.size > 0) {
      const [nextId, nextY] = this.pointers.entries().next().value;
      this.pointerActive = nextId;
      this.lastTouchY = nextY;
      this.velSamples = [{ y: nextY, t: performance.now() }];
      this.el.setPointerCapture?.(nextId);
      return;
    }

    this.pointerActive = null;
    if (!this.dragging) return;
    this.dragging = false;
    // Compute flick velocity from last samples
    if (this.velSamples.length >= 2) {
      const a = this.velSamples[0];
      const b = this.velSamples[this.velSamples.length - 1];
      const dt = (b.t - a.t) / 1000;
      if (dt > 0.01) {
        const vy = (b.y - a.y) / dt;         // px/s
        this.velocity = -vy;                  // inverted: scroll in drag direction
      }
    }
    // cap velocity to sensible range
    this.velocity = Math.max(-6000, Math.min(6000, this.velocity));
  }

  _onWheel(e) {
    e.preventDefault();
    this.offset = this._wrap(this.offset + e.deltaY);
    this.velocity = e.deltaY * 6;
    this._render();
  }

  _frame(ts) {
    if (!this.lastFrameTs) this.lastFrameTs = ts;
    const dt = Math.min(0.05, (ts - this.lastFrameTs) / 1000);
    this.lastFrameTs = ts;

    if (!this.dragging && Math.abs(this.velocity) > 1) {
      this.offset = this._wrap(this.offset + this.velocity * dt);
      // exponential friction
      const k = Math.pow(this.frictionPerFrame, dt * 60);
      this.velocity *= k;
      if (Math.abs(this.velocity) < 1.5) this.velocity = 0;
      this._render();
    } else if (this.dragging) {
      // live velocity while dragging — estimate from samples
      if (this.velSamples.length >= 2) {
        const a = this.velSamples[0];
        const b = this.velSamples[this.velSamples.length - 1];
        const sampleDt = (b.t - a.t) / 1000;
        if (sampleDt > 0.01) this.velocity = -((b.y - a.y) / sampleDt);
      }
    }

    setVelocity(this.velocity);
    tickClick(ts);
    this.rafId = requestAnimationFrame(this._frame);
  }

  jumpToRandom() {
    if (this.items.length === 0) return;
    const i = Math.floor(Math.random() * this.items.length);
    this.offset = this._wrap(i * this.rowH);
    this.velocity = 0;
    this._render(true);
  }

  getCenterItem() {
    return this.items[this.lastCenterIndex] || null;
  }

  resize() {
    this._layout();
    this._render(true);
  }

  setInertia(v) {
    const n = Math.max(0, Math.min(100, +v || 0)) / 100;
    this.frictionPerFrame = 0.75 + n * 0.245;
  }

  stop() {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }
}
