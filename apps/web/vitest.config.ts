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
      // Só sobem. O geral é baixo porque o painel ainda quase não tem testes.
      thresholds: {
        statements: 31,
        branches: 28,
        functions: 26,
        lines: 32,
        // Fluxo crítico: acesso e batida de ponto.
        'src/{pages/WorkerClock,pages/WorkerPinLogin,components/ProtectedRoute,lib/csv}.{ts,tsx}': {
          statements: 80,
          branches: 70,
          functions: 70,
          lines: 80,
        },
      },
    },
  },
});
