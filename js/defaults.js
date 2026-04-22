// Default gallery: recognizable emoji characters as visuals (large, high-contrast,
// work offline without bundled images). Parents replace with real photos via Settings.
// Each entry has a synthesizer for a gentle associated sound.

export const DEFAULT_ITEMS = [
  { id: 'cat',   label: 'Kot',      emoji: '🐱', tone: { type: 'meow',  freq: 520 } },
  { id: 'dog',   label: 'Pies',     emoji: '🐶', tone: { type: 'woof',  freq: 210 } },
  { id: 'cow',   label: 'Krowa',    emoji: '🐮', tone: { type: 'moo',   freq: 170 } },
  { id: 'pig',   label: 'Świnka',   emoji: '🐷', tone: { type: 'oink',  freq: 280 } },
  { id: 'duck',  label: 'Kaczka',   emoji: '🦆', tone: { type: 'quack', freq: 420 } },
  { id: 'bird',  label: 'Ptaszek',  emoji: '🐦', tone: { type: 'chirp', freq: 880 } },
  { id: 'horse', label: 'Konik',    emoji: '🐴', tone: { type: 'neigh', freq: 300 } },
  { id: 'sheep', label: 'Owca',     emoji: '🐑', tone: { type: 'baa',   freq: 360 } },
  { id: 'bear',  label: 'Miś',      emoji: '🐻', tone: { type: 'woof',  freq: 150 } },
  { id: 'fox',   label: 'Lis',      emoji: '🦊', tone: { type: 'chirp', freq: 700 } },
  { id: 'sun',   label: 'Słońce',   emoji: '🌞', tone: { type: 'bell',  freq: 660 } },
  { id: 'moon',  label: 'Księżyc',  emoji: '🌙', tone: { type: 'bell',  freq: 440 } },
  { id: 'apple', label: 'Jabłko',   emoji: '🍎', tone: { type: 'bell',  freq: 520 } },
  { id: 'ball',  label: 'Piłka',    emoji: '⚽', tone: { type: 'bell',  freq: 380 } },
  { id: 'car',   label: 'Auto',     emoji: '🚗', tone: { type: 'woof',  freq: 120 } },
  { id: 'train', label: 'Pociąg',   emoji: '🚂', tone: { type: 'woof',  freq: 90  } }
];

export function pickRandomSet(n = 12) {
  const pool = [...DEFAULT_ITEMS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(n, pool.length));
}
