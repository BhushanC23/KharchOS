import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import {
  guardApiRequest,
  MAX_AI_INSIGHTS_BODY_BYTES,
  MAX_PARSE_RECEIPT_BODY_BYTES,
  type ServerEnvMap,
} from './api/_lib/authGuard.js';
import {
  handleAiInsightsRequest,
  handleParseReceiptRequest,
} from './api/_lib/geminiService.js';

function mountLocalApiRoutes(middlewares: Connect.Server, serverEnv: ServerEnvMap): void {
  middlewares.use('/api/parse-receipt', (req, res) => {
    if (!guardApiRequest(req, res, serverEnv, MAX_PARSE_RECEIPT_BODY_BYTES)) {
      return;
    }
    void handleParseReceiptRequest(req, res, serverEnv, MAX_PARSE_RECEIPT_BODY_BYTES);
  });
  middlewares.use('/api/ai-insights', (req, res) => {
    if (!guardApiRequest(req, res, serverEnv, MAX_AI_INSIGHTS_BODY_BYTES)) {
      return;
    }
    void handleAiInsightsRequest(req, res, serverEnv, MAX_AI_INSIGHTS_BODY_BYTES);
  });
}

function localApiMiddleware(serverEnv: ServerEnvMap): Plugin {
  return {
    name: 'kharchos-local-api-middleware',
    configureServer(server) {
      mountLocalApiRoutes(server.middlewares, serverEnv);
    },
    configurePreviewServer(server) {
      mountLocalApiRoutes(server.middlewares, serverEnv);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Load .env and .env.local server-side ONLY (never exposed via define/import.meta.env).
  const loaded = loadEnv(mode, process.cwd(), '');
  const serverEnv: ServerEnvMap = {
    ...process.env,
    ...loaded,
  };

  return {
    plugins: [
      react(),
      tailwindcss(),
      localApiMiddleware(serverEnv),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.svg',
          'apple-touch-icon.png',
          'icon-192.png',
          'icon-512.png',
        ],
        manifest: {
          name: 'KharchOS',
          short_name: 'KharchOS',
          description:
            'Personal mobile-first expense and investment tracker backed by Google Sheets.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          theme_color: '#08090A',
          background_color: '#08090A',
          categories: ['finance', 'productivity'],
          icons: [
            {
              src: 'icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          share_target: {
            action: '/share-target',
            method: 'POST',
            enctype: 'multipart/form-data',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
              files: [
                {
                  name: 'receipt',
                  accept: ['image/png', 'image/jpeg', 'image/webp'],
                },
              ],
            },
          },
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
              {
                name: 'vendor-motion',
                test: /[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/,
              },
              {
                name: 'vendor-icons',
                test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
