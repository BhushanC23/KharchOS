/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { saveSharedPayload, type SharedInboxPayload } from './services/shareInbox';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
};

const MAX_SHARED_IMAGE_BYTES = 15 * 1024 * 1024;

self.addEventListener('install', () => {
  void self.skipWaiting();
});

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Preserve SPA navigation offline while leaving /api/* and /share-target untouched.
const navigationHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/api\//, /^\/share-target/],
  })
);

async function handleShareTarget(request: Request): Promise<Response> {
  try {
    const formData = await request.formData();
    const rawFile = formData.get('receipt');
    const title = String(formData.get('title') ?? '').trim();
    const text = String(formData.get('text') ?? '').trim();
    const url = String(formData.get('url') ?? '').trim();

    const payload: SharedInboxPayload = {
      title,
      text,
      url,
      receivedAt: new Date().toISOString(),
    };

    if (rawFile instanceof Blob && rawFile.size > 0 && rawFile.size <= MAX_SHARED_IMAGE_BYTES) {
      payload.fileBlob = rawFile;
      payload.fileType = rawFile.type || 'image/jpeg';
      if (rawFile instanceof File && rawFile.name) {
        payload.fileName = rawFile.name;
      }
    }

    await saveSharedPayload(payload);
    return Response.redirect('/?shared=1', 303);
  } catch {
    return Response.redirect('/?shared=error', 303);
  }
}

self.addEventListener('fetch', (event) => {
  const reqUrl = new URL(event.request.url);
  if (
    reqUrl.origin === self.location.origin &&
    reqUrl.pathname === '/share-target' &&
    event.request.method === 'POST'
  ) {
    event.respondWith(handleShareTarget(event.request));
  }
});
