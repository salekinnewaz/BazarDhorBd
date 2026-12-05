import { useEffect, useState } from 'react';
import { parseRoute, SeoRoute } from '../utils/seo';

/**
 * The current SEO route.
 *
 * The app was originally a single page with its state in React. The clean
 * URLs are layered on top: the pathname is the source of truth for *which
 * page* is shown, while the app's own state (selected area, language, cart)
 * stays where it was.
 *
 * The `popstate` listener is what makes the back button work — without it,
 * a shopper who navigates from `/price/soybean-oil-5l` back to the home page
 * would be stuck on the product page.
 */
export function useSeoRoute(): SeoRoute {
  const [route, setRoute] = useState<SeoRoute>(() =>
    parseRoute(window.location.pathname),
  );

  useEffect(() => {
    const onPopState = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return route;
}

/**
 * Navigate to a clean URL.
 *
 * `pushState` is used rather than an `<a href>` so the app does not reload —
 * the shell stays mounted and the transition is instant, which matters on the
 * slow connections this app is built for.
 */
export function navigateTo(path: string): void {
  if (window.location.pathname === path) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * Apply the page's metadata to the document head.
 *
 * This is the client-side half of the SEO work — the pre-renderer writes
 * the same tags into the static HTML, and this keeps them correct after the
 * app takes over and navigates between routes.
 */
export function useDocumentMeta(meta: {
  title: string;
  description: string;
  ogImage: string;
  canonical: string;
}): void {
  useEffect(() => {
    document.title = meta.title;

    const setMeta = (selector: string, attr: string, value: string) => {
      let el = document.head.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        const [key, val] = selector.replace(/[[\]]/g, '').split('=');
        el.setAttribute(key, val);
        document.head.appendChild(el);
      }
      el.setAttribute(attr, value);
    };

    setMeta('meta[name="description"]', 'content', meta.description);
    setMeta('meta[property="og:title"]', 'content', meta.title);
    setMeta('meta[property="og:description"]', 'content', meta.description);
    setMeta('meta[property="og:image"]', 'content', meta.ogImage);
    setMeta('meta[property="og:url"]', 'content', meta.canonical);

    let canonical = document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = meta.canonical;
  }, [meta]);
}

/**
 * Inject a JSON-LD block into the head.
 *
 * The block is replaced rather than appended on every route change, so
 * navigating between pages does not leave a trail of stale schemas behind.
 */
export function useJsonLd(schemas: Record<string, unknown>[]): void {
  useEffect(() => {
    const id = 'seo-jsonld';
    document.getElementById(id)?.remove();

    if (schemas.length === 0) return;

    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = id;
    script.textContent = JSON.stringify(schemas);
    document.head.appendChild(script);

    return () => script.remove();
  }, [schemas]);
}
