import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      // Season 2 palette: pitch greens, gold for the player, coral for the Brain.
      colors: {
        pitch: {
          950: '#0B2F22',
          900: '#0E3B2B',
          800: '#164A37',
          700: '#1E5A43',
          600: '#24604A',
          500: '#3E7A62',
          400: '#6E9C86',
          300: '#A8C5B5',
          200: '#C9DDD2',
        },
        gold: { DEFAULT: '#FFC93C', light: '#FFE08A' },
        coral: { DEFAULT: '#FF6B5A', ink: '#2A0B07' },
        chalk: '#F4F1E8',
        ink: '#0B1F17',
        // Older pages are written against Tailwind's gray. Until each one is
        // restyled, gray is retuned to pitch-tinted neutrals so they sit on the
        // same palette as the new screens.
        gray: {
          50: '#F4F1E8',
          100: '#E8EDE4',
          200: '#D3E2D9',
          300: '#BCD3C6',
          400: '#A8C5B5',
          500: '#8AB19D',
          600: '#5E8C76',
          700: '#2E6750',
          800: '#1A5039',
          900: '#123F2E',
          950: '#0A2B20',
        },
      },
      fontFamily: {
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        // Flat look: the old glows are switched off rather than removed, so
        // pages that still use them don't need touching yet.
        glow: 'none',
        'glow-strong': 'none',
      },
      keyframes: {
        pop: {
          '0%, 100%': { transform: 'scale(1)' },
          '45%': { transform: 'scale(1.18)' },
        },
        'pop-in': {
          '0%': { opacity: '0', transform: 'scale(0.92) translateY(8px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'glow-pulse': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(255, 201, 60, 0)' },
          '50%': { boxShadow: '0 0 0 4px rgba(255, 201, 60, 0.35)' },
        },
        shine: {
          '0%': { transform: 'translateX(-130%) skewX(-12deg)' },
          '100%': { transform: 'translateX(230%) skewX(-12deg)' },
        },
        confetti: {
          '0%': { opacity: '1', transform: 'translateY(0) rotate(0deg)' },
          '100%': { opacity: '0', transform: 'translateY(240px) rotate(540deg)' },
        },
        stamp: {
          '0%': { opacity: '0', transform: 'scale(1.6) rotate(-8deg)' },
          '60%': { opacity: '1', transform: 'scale(0.94) rotate(-8deg)' },
          '100%': { opacity: '1', transform: 'scale(1) rotate(-8deg)' },
        },
      },
      animation: {
        pop: 'pop 0.32s ease-out',
        'pop-in': 'pop-in 0.36s cubic-bezier(0.34, 1.56, 0.64, 1)',
        'slide-up': 'slide-up 0.3s ease-out',
        'glow-pulse': 'glow-pulse 2.4s ease-in-out infinite',
        confetti: 'confetti 1.2s ease-out forwards',
        stamp: 'stamp 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
