/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        fincore: {
          navy: '#101928',
          blue: '#246bd8',
          canvas: '#f5f7fb',
        },
      },
    },
  },
  plugins: [],
};
