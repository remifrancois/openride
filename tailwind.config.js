/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Manrope Variable', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
        sans: ['Manrope Variable', 'system-ui', 'sans-serif'],
      },
      colors: {
        ink: '#12303b',
        'ink-soft': '#4a636d',
        accent: '#cef96a',
        live: '#69ddbd',
        warn: '#ff8d83',
        amber: '#ffbf6a',
      },
    },
  },
  plugins: [],
};
