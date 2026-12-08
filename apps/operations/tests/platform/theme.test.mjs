import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { accents, themeBoot } from '../../domain/platform/theme.mjs';

test('changing a theme in another tab updates the document and browser chrome', () => {
  const preferences = new Map([['jw-theme', 'dark'], ['jw-accent', 'blue']]);
  const root = {
    style: {},
    dataset: {},
    classList: { toggle(name, on) { root[name] = on; } },
  };
  let chromeColor;
  let onStorage;
  runInNewContext(themeBoot, {
    document: {
      documentElement: root,
      querySelector: () => ({ setAttribute: (_, value) => { chromeColor = value; } }),
    },
    window: { addEventListener: (name, fn) => { if (name === 'storage') onStorage = fn; } },
    localStorage: { getItem: (key) => preferences.get(key) ?? null },
  });
  assert.equal(root.dark, true);
  assert.equal(root.dataset.accent, 'blue');
  assert.equal(chromeColor, '#000000');
  preferences.set('jw-accent', 'violet');
  onStorage({ key: 'jw-accent' });
  assert.equal(root.dataset.accent, 'violet');
  preferences.clear();
  onStorage({ key: null });
  assert.equal(root.dark, false);
  assert.equal(root.style.colorScheme, 'light');
  assert.equal(root.dataset.accent, 'black');
  preferences.set('jw-accent', 'neutral');
  onStorage({ key: 'jw-accent' });
  assert.equal(root.dataset.accent, 'black');
  assert.equal(chromeColor, '#ffffff');
});

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map((part) => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('all primary button palettes keep readable text in both modes', () => {
  for (const [key, accent] of Object.entries(accents)) {
    for (const mode of ['light', 'dark']) {
      const colors = accent[mode];
      const text = luminance(colors['on-primary']);
      for (const state of ['primary', 'primary-hover']) {
        const fill = luminance(colors[state]);
        const contrast = (Math.max(text, fill) + 0.05) / (Math.min(text, fill) + 0.05);
        assert.ok(contrast >= 4.5, [key, mode, state, contrast].join(' '));
      }
    }
  }
});
