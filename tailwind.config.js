const path = require('path');
module.exports = {
  darkMode: 'class',
  content: [
    path.join(__dirname, 'frontend/index.html'),
    path.join(__dirname, 'frontend/src/**/*.{js,jsx}'),
  ],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef2ff', 100: '#e0e7ff', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca' },
      },
      fontFamily: { sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
