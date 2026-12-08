/// <reference types="vitest" />
import { defineConfig, Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'crypto';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';

/**
 * PWA-06: stamps dist/sw.js with a build version and the list of emitted assets, so
 * each deploy gets its own static cache (the old one is deleted on activate) and the
 * new bundle is precached on install.
 */
const swManifestPlugin = (): Plugin => {
  let assets: string[] = [];
  let outDir = 'dist';
  return {
    name: 'sw-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      // Entry chunks, CSS and fonts; lazy chunks are cached on first use instead
      assets = Object.values(bundle)
        .filter((f) => (f.type === 'chunk' && f.isEntry) || /\.(css|woff2?)$/.test(f.fileName))
        .map((f) => `/${f.fileName}`);
    },
    closeBundle() {
      const swPath = resolve(outDir, 'sw.js');
      if (!existsSync(swPath)) return;
      const version = createHash('sha256').update(assets.sort().join('|')).digest('hex').slice(0, 12);
      const source = readFileSync(swPath, 'utf-8')
        .replace("'__SW_VERSION__'", JSON.stringify(version))
        .replace('/*__PRECACHE_ASSETS__*/ []', JSON.stringify(assets));
      writeFileSync(swPath, source);
    },
  };
};

const isTest = Boolean(process.env.VITEST);

// https://vitejs.dev/config/
export default defineConfig({
  // Vitest 4 bundles Vite 8's OXC JSX transform; omit plugin-react in test mode to avoid
  // Vite 5 plugin esbuild/oxc deprecation warnings while keeping React Babel for Vite 5 builds (OPS-05).
  plugins: [...(isTest ? [] : [react()]), swManifestPlugin()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  build: {
    rollupOptions: {
      output: {
        // OPS-20: long-lived vendor chunks for what every page needs. Charts, PDF and
        // Excel libraries are only reached through lazy imports (Analytics page, export),
        // so Rollup already puts them in their own on-demand chunks — forcing them into
        // named chunks here would make the entry preload them.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@fullcalendar')) return 'vendor-fullcalendar';
          if (id.includes('@ant-design/icons')) return 'vendor-antd-icons';
          if (/node_modules[\\/](antd|rc-[^\\/]+|@rc-component[\\/][^\\/]+|@ant-design[\\/](cssinjs|colors|fast-color|react-slick))[\\/]/.test(id)) return 'vendor-antd';
          if (/node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
          return undefined;
        },
      },
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'antd',
      'antd/locale/vi_VN',
      'antd/locale/en_US',
      'react-i18next',
      'i18next',
      '@ant-design/icons',
      '@fullcalendar/react',
    ],
  },
  server: {
    port: 3000, // Serve the frontend on port 3000
    host: 'localhost',
    hmr: {
      clientPort: 3000,
    },
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false,
      },
      // Socket.IO goes through the same origin as the API (RT-02)
      '/socket.io': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    // Full antd/FullCalendar render tests exceed 5s when the whole suite runs in parallel
    testTimeout: 20000,
  },
});
