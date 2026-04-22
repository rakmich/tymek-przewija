// Main controller: orchestrates landing → app, scroller, audio, sensors, settings.

import { pickRandomSet, DEFAULT_ITEMS } from './defaults.js';
import { initAudio, resume as resumeAudio, setMasterVolume, silenceAll, registerCustomSound } from './audio.js';
import { Scroller } from './scroller.js';
import { MicSensor, ShakeSensor } from './sensors.js';
import { Settings } from './settings.js';
import { getAllItems } from './db.js';

// ---- Install prompt ----
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  const hint = document.getElementById('installHint');
  const btn = document.getElementById('installBtn');
  if (hint) hint.hidden = false;
  if (btn) btn.hidden = false;
});

document.getElementById('installBtn')?.addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  try { await deferredInstall.userChoice; } catch (e) {}
  deferredInstall = null;
  document.getElementById('installBtn').hidden = true;
  document.getElementById('installHint').hidden = true;
});

window.addEventListener('appinstalled', () => {
  deferredInstall = null;
});

// ---- Service worker ----
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
  });
}

// ---- Global input hardening (palm rejection, no default gestures) ----
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('gesturechange', (e) => e.preventDefault());
document.addEventListener('gestureend', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });
document.addEventListener('touchstart', (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });
// Pull-to-refresh guard (Chrome mobile)
document.body.addEventListener('touchstart', (e) => {
  if (e.touches[0].clientY < 5) e.preventDefault();
}, { passive: false });

// ---- Orientation guard ----
const orientationWarning = document.getElementById('orientationWarning');
const hasMouse = matchMedia('(any-pointer: fine)').matches;
function checkOrientation() {
  const portrait = window.innerHeight > window.innerWidth;
  orientationWarning.hidden = !(portrait && !hasMouse);
}
window.addEventListener('resize', checkOrientation);
window.addEventListener('orientationchange', checkOrientation);

async function tryLockLandscape() {
  try {
    if (screen.orientation?.lock) await screen.orientation.lock('landscape');
  } catch (e) { /* unsupported or not fullscreen */ }
}

async function enterFullscreen() {
  try {
    const el = document.documentElement;
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    await tryLockLandscape();
  } catch (e) { /* user denied or unsupported */ }
}

async function exitFullscreen() {
  try {
    if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
  } catch (e) {}
}

// ---- App state ----
let scroller = null;
let micSensor = null;
let shakeSensor = null;
let settings = null;
let currentSettings = {
  micSens: 60, shakeSens: 55, volume: 70, inertia: 50,
  fullscreen: false, micEnabled: true, shakeEnabled: true
};

async function buildItemsList() {
  // Compose gallery: use user-uploaded images if any (paired with user sounds by round-robin),
  // else defaults.
  const all = await getAllItems();
  const userImages = all.filter((i) => i.kind === 'image');
  const userSounds = all.filter((i) => i.kind === 'sound');

  // Register user sounds with audio engine
  for (const s of userSounds) await registerCustomSound(String(s.id), s.blob);

  if (userImages.length >= 3) {
    const items = userImages.map((img, idx) => ({
      id: 'user-' + img.id,
      label: img.name,
      imageUrl: URL.createObjectURL(img.blob),
      customSoundId: userSounds.length
        ? String(userSounds[idx % userSounds.length].id)
        : null,
      tone: userSounds.length ? null : DEFAULT_ITEMS[idx % DEFAULT_ITEMS.length].tone
    }));
    return shuffled(items);
  }
  return pickRandomSet(12);
}

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const fader = document.getElementById('fader');

async function triggerReset() {
  if (fader.classList.contains('on')) return;
  silenceAll();
  fader.classList.add('on');
  await wait(900);
  const next = await buildItemsList();
  scroller.setItems(next);
  scroller.jumpToRandom();
  await wait(250);
  fader.classList.remove('on');
}

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function startApp() {
  initAudio();
  await resumeAudio();
  setMasterVolume(currentSettings.volume / 100);

  // UI transition
  document.getElementById('landing').hidden = true;
  const app = document.getElementById('app');
  app.hidden = false;

  // Try fullscreen & landscape lock (must be in a user gesture)
  if (currentSettings.fullscreen !== false) {
    await enterFullscreen();
  }

  // Build scroller
  const scrollerEl = document.getElementById('scroller');
  const trackEl = document.getElementById('track');
  scroller = new Scroller(scrollerEl, trackEl);
  scroller.setInertia(currentSettings.inertia);
  const items = await buildItemsList();
  scroller.setItems(items);
  window.addEventListener('resize', () => scroller.resize());

  // Sensors
  micSensor = new MicSensor(initAudio());
  micSensor.onLevel = (lvl) => {
    const meter = document.getElementById('micMeter');
    if (meter) meter.style.width = (lvl * 100).toFixed(1) + '%';
  };
  micSensor.onTrigger = () => { if (currentSettings.micEnabled) triggerReset(); };

  shakeSensor = new ShakeSensor();
  shakeSensor.onTrigger = () => { if (currentSettings.shakeEnabled) triggerReset(); };

  if (currentSettings.micEnabled) {
    const ok = await micSensor.start();
    if (!ok) console.warn('Mikrofon niedostępny');
  }
  if (currentSettings.shakeEnabled) {
    await shakeSensor.start();
  }

  applySensorSensitivity();

  checkOrientation();
}

function applySensorSensitivity() {
  if (micSensor) micSensor.setSensitivity(currentSettings.micSens / 100);
  if (shakeSensor) shakeSensor.setSensitivity(currentSettings.shakeSens / 100);
}

function wireSettings() {
  settings = new Settings({
    dialog: document.getElementById('settings'),
    corner: document.getElementById('cornerHold'),
    onChange: async (vals, meta) => {
      const wasFullscreen = currentSettings.fullscreen;
      const wasMic = currentSettings.micEnabled;
      const wasShake = currentSettings.shakeEnabled;
      currentSettings = vals;
      setMasterVolume(vals.volume / 100);
      applySensorSensitivity();
      if (scroller) scroller.setInertia(vals.inertia);

      if (vals.fullscreen !== wasFullscreen) {
        if (vals.fullscreen) await enterFullscreen();
        else await exitFullscreen();
      }
      if (vals.micEnabled !== wasMic) {
        if (vals.micEnabled && micSensor) await micSensor.start();
        else if (micSensor) micSensor.stop();
      }
      if (vals.shakeEnabled !== wasShake) {
        if (vals.shakeEnabled && shakeSensor) await shakeSensor.start();
        else if (shakeSensor) shakeSensor.stop();
      }

      if (meta?.galleryChanged && scroller) {
        const next = await buildItemsList();
        scroller.setItems(next);
      }
    }
  });
  settings.load();
}

wireSettings();
checkOrientation();

document.getElementById('startButton').addEventListener('click', async () => {
  // Load saved settings before starting
  const loaded = settings?.values;
  if (loaded) currentSettings = { ...currentSettings, ...loaded };
  try {
    await startApp();
  } catch (e) {
    console.error('Błąd startu aplikacji', e);
    alert('Nie udało się uruchomić aplikacji. Sprawdź uprawnienia mikrofonu.');
  }
});

// If user exits fullscreen via system UI, reflect in settings toggle
document.addEventListener('fullscreenchange', () => {
  const on = !!document.fullscreenElement;
  const toggle = document.getElementById('fullscreenToggle');
  if (toggle) toggle.checked = on;
  currentSettings.fullscreen = on;
});

// Visibility: pause audio when hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden) silenceAll();
});
