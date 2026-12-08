// Neutral surfaces stay unchanged; only actions, selection and focus use color.
const palette = (primary, hover, background, text, border, dark) => ({
  primary,
  'primary-hover': hover,
  'on-primary': dark ? '#111111' : '#ffffff',
  'accent-bg': background,
  'accent-text': text,
  'accent-border': border,
  'timer-subtext': dark ? '#111111' : '#ffffff',
  'toast-bg': primary,
});
export const accents = {
  black: {
    label: '검정',
    swatch: '#111111',
    light: palette('#111111', '#303030', '#ededed', '#171717', '#767676', false),
    dark: palette('#101010', '#272727', '#292929', '#f5f5f5', '#898989', false),
  },
  red: {
    label: '빨강',
    swatch: '#ef4444',
    light: palette(
      '#b91c1c',
      '#991b1b',
      '#fff1f2',
      '#a61b1b',
      '#da6565',
      false,
    ),
    dark: palette('#ff6961', '#ff8982', '#2b1c1e', '#fca5a5', '#b45e65', true),
  },
  orange: {
    label: '주황',
    swatch: '#f97316',
    light: palette(
      '#b94308',
      '#923400',
      '#fff4eb',
      '#a83b05',
      '#cf763b',
      false,
    ),
    dark: palette('#ff9f0a', '#ffb640', '#2c2118', '#fdba74', '#b97c45', true),
  },
  yellow: {
    label: '노랑',
    swatch: '#facc15',
    light: palette('#facc15', '#eab308', '#fffbea', '#755700', '#b4952a', true),
    dark: palette('#ffd60a', '#ffe04c', '#282415', '#fde047', '#a39437', true),
  },
  green: {
    label: '초록',
    swatch: '#22c55e',
    light: palette(
      '#167345',
      '#115c36',
      '#effbf3',
      '#12643b',
      '#55a578',
      false,
    ),
    dark: palette('#30d158', '#62dc7e', '#18281e', '#86efac', '#4c996b', true),
  },
  blue: {
    label: '파랑',
    swatch: '#3b82f6',
    light: palette(
      '#235ec8',
      '#1b4ba4',
      '#eff6ff',
      '#1d52b0',
      '#6c99df',
      false,
    ),
    dark: palette('#409cff', '#69b1ff', '#192433', '#93c5fd', '#547eac', true),
  },
  indigo: {
    label: '남색',
    swatch: '#4f46e5',
    light: palette(
      '#4338ca',
      '#3730a3',
      '#f2f2ff',
      '#4033b0',
      '#8e87d4',
      false,
    ),
    dark: palette('#918eff', '#acaaff', '#202137', '#b5b9ff', '#787cae', true),
  },
  violet: {
    label: '보라',
    swatch: '#a855f7',
    light: palette(
      '#7e22ce',
      '#6b21a8',
      '#faf3ff',
      '#7520b5',
      '#b983dd',
      false,
    ),
    dark: palette('#ce79f5', '#d99af8', '#281e32', '#d8b4fe', '#9672b6', true),
  },
};
export const validAccent = (value) =>
  Object.hasOwn(accents, value || '') ? value : 'black';
export const accentStyles = Object.entries(accents)
  .map(([id, colors]) =>
    ['light', 'dark']
      .map(
        (mode) =>
          `:root${mode === 'dark' ? '.dark' : ':not(.dark)'}[data-accent="${id}"]{${Object.entries(
            colors[mode],
          )
            .map(([key, value]) => `--${key}:${value}`)
            .join(';')}}`,
      )
      .join(''),
  )
  .join('');
export const themeBoot = `(function () {
  const accents = ${JSON.stringify(Object.keys(accents))};
  function apply() {
    try {
      const root = document.documentElement;
      const dark = localStorage.getItem('jw-theme') === 'dark';
      const accent = localStorage.getItem('jw-accent');
      root.classList.toggle('dark', dark);
      root.style.colorScheme = dark ? 'dark' : 'light';
      root.dataset.accent = accents.includes(accent) ? accent : 'black';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#ffffff');
    } catch {}
  }
  apply();
  window.addEventListener('storage', function (event) {
    if (event.key === 'jw-theme' || event.key === 'jw-accent' || event.key === null) apply();
  });
})();`;
