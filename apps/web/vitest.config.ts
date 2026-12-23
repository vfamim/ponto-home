import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/__tests__/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/__tests__/**', 'src/main.tsx'],
      // Só sobem.
      thresholds: {
        statements: 60,
        branches: 54,
        functions: 61,
        lines: 61,
        // Fluxo crítico: acesso, batida de ponto e jornada.
        'src/{pages/WorkerClock,pages/WorkerPinLogin,components/ProtectedRoute,components/SchedulePanel,components/JustifyPanel,lib/csv,lib/schedule}.{ts,tsx}': {
          statements: 80,
          branches: 70,
          functions: 70,
          lines: 80,
        },
      },
    },
  },
});
