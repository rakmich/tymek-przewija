// Settings UI controller (Polish labels). Hidden entry: press-and-hold top-right for 5s.

import { getAllItems, putItem, deleteItem, getSetting, setSetting } from './db.js';
import { registerCustomSound, clearCustomSounds } from './audio.js';
import { VERSION } from './version.js';

const HOLD_MS = 4000;

export class Settings {
  constructor({ dialog, corner, onChange }) {
    this.dialog = dialog;
    this.corner = corner;
    this.onChange = onChange;

    this.ring = corner.querySelector('.corner-ring');
    this.fg = corner.querySelector('.corner-ring-fg');
    this.closeBtn = document.getElementById('settingsClose');
    this.micSens = document.getElementById('micSens');
    this.shakeSens = document.getElementById('shakeSens');
    this.volume = document.getElementById('volume');
    this.inertia = document.getElementById('inertia');
    this.fullscreen = document.getElementById('fullscreenToggle');
    this.micEnabled = document.getElementById('micEnabled');
    this.shakeEnabled = document.getElementById('shakeEnabled');
    this.micMeter = document.getElementById('micMeter');
    this.gallery = document.getElementById('gallery');
    this.addImage = document.getElementById('addImage');
    this.addSound = document.getElementById('addSound');
    this.resetBtn = document.getElementById('resetDefaults');
    this.versionTag = document.getElementById('appVersion');
    if (this.versionTag) {
      const fromCache = navigator.serviceWorker?.controller ? ' · z cache' : '';
      this.versionTag.textContent = `Wersja ${VERSION}${fromCache}`;
    }

    this.values = {
      micSens: 60, shakeSens: 55, volume: 70, inertia: 50,
      fullscreen: false, micEnabled: true, shakeEnabled: true
    };

    this._holdStart = 0;
    this._holdRaf = null;
    this._holdActive = false;
    this._holdPointer = null;

    this._bindHold();
    this._bindUI();
  }

  async load() {
    const saved = await getSetting('ui', null);
    if (saved) this.values = { ...this.values, ...saved };
    this.micSens.value = this.values.micSens;
    this.shakeSens.value = this.values.shakeSens;
    this.volume.value = this.values.volume;
    this.inertia.value = this.values.inertia;
    this.fullscreen.checked = !!this.values.fullscreen;
    this.micEnabled.checked = !!this.values.micEnabled;
    this.shakeEnabled.checked = !!this.values.shakeEnabled;
    this._syncLabels();
    this.onChange?.(this.values);
  }

  _syncLabels() {
    document.getElementById('micSensVal').textContent = this.micSens.value;
    document.getElementById('shakeSensVal').textContent = this.shakeSens.value;
    document.getElementById('volumeVal').textContent = this.volume.value;
    document.getElementById('inertiaVal').textContent = this.inertia.value;
  }

  async _save() {
    await setSetting('ui', this.values);
  }

  _bindUI() {
    const push = async () => {
      this.values = {
        micSens: +this.micSens.value,
        shakeSens: +this.shakeSens.value,
        volume: +this.volume.value,
        inertia: +this.inertia.value,
        fullscreen: this.fullscreen.checked,
        micEnabled: this.micEnabled.checked,
        shakeEnabled: this.shakeEnabled.checked
      };
      this._syncLabels();
      await this._save();
      this.onChange?.(this.values);
    };
    [this.micSens, this.shakeSens, this.volume, this.inertia].forEach((el) =>
      el.addEventListener('input', push));
    [this.fullscreen, this.micEnabled, this.shakeEnabled].forEach((el) =>
      el.addEventListener('change', push));

    this.closeBtn.addEventListener('click', () => this.close());

    this.addImage.addEventListener('change', (e) => this._handleFiles(e, 'image'));
    this.addSound.addEventListener('change', (e) => this._handleFiles(e, 'sound'));
    this.resetBtn.addEventListener('click', async () => {
      if (!confirm('Usunąć wszystkie dodane obrazy i dźwięki?')) return;
      const all = await getAllItems();
      for (const it of all) await deleteItem(it.id);
      clearCustomSounds();
      await this.refreshGallery();
      this.onChange?.(this.values, { galleryChanged: true });
    });
  }

  async _handleFiles(e, kind) {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      await putItem({ kind, name: f.name, blob: f, mime: f.type });
    }
    e.target.value = '';
    await this.refreshGallery();
    this.onChange?.(this.values, { galleryChanged: true });
  }

  async refreshGallery() {
    const items = await getAllItems();
    this.gallery.innerHTML = '';
    for (const it of items) {
      const tile = document.createElement('div');
      tile.className = 'gallery-tile';
      if (it.kind === 'image') {
        const url = URL.createObjectURL(it.blob);
        const img = document.createElement('img');
        img.src = url;
        img.alt = it.name;
        tile.appendChild(img);
      } else {
        const tag = document.createElement('span');
        tag.textContent = '🎵';
        tile.appendChild(tag);
        const name = document.createElement('div');
        name.className = 'audio-tag';
        name.textContent = it.name;
        tile.appendChild(name);
      }
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '✕';
      del.setAttribute('aria-label', 'Usuń');
      del.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await deleteItem(it.id);
        await this.refreshGallery();
        this.onChange?.(this.values, { galleryChanged: true });
      });
      tile.appendChild(del);
      this.gallery.appendChild(tile);
    }
  }

  open() {
    this.refreshGallery();
    if (!this.dialog.open) this.dialog.showModal();
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }

  _bindHold() {
    const onDown = (e) => {
      // only primary pointer, and only inside corner
      this._holdPointer = e.pointerId;
      this._holdStart = performance.now();
      this._holdActive = true;
      this.ring.classList.add('active');
      this._tickHold();
    };
    const onUp = (e) => {
      if (this._holdPointer !== e.pointerId && e) return;
      this._cancelHold();
    };
    this.corner.addEventListener('pointerdown', onDown);
    this.corner.addEventListener('pointerup', onUp);
    this.corner.addEventListener('pointercancel', onUp);
    this.corner.addEventListener('pointerleave', onUp);
  }

  _tickHold() {
    if (!this._holdActive) return;
    const elapsed = performance.now() - this._holdStart;
    const p = Math.min(1, elapsed / HOLD_MS);
    // dash-array on circle r=28 is 2*PI*28 ≈ 176
    this.fg.style.strokeDashoffset = (176 * (1 - p)).toFixed(1);
    if (p >= 1) {
      this._cancelHold();
      this.open();
      return;
    }
    this._holdRaf = requestAnimationFrame(() => this._tickHold());
  }

  _cancelHold() {
    this._holdActive = false;
    this._holdPointer = null;
    if (this._holdRaf) cancelAnimationFrame(this._holdRaf);
    this._holdRaf = null;
    this.fg.style.strokeDashoffset = '176';
    this.ring.classList.remove('active');
  }
}

export async function loadCustomSoundsInto(audioRegister) {
  const items = await getAllItems();
  for (const it of items) {
    if (it.kind === 'sound') {
      await registerCustomSound(String(it.id), it.blob);
    }
  }
  return items;
}
