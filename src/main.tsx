import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);

/**
 * Mark the app as ready.
 *
 * The pre-renderer puts a readable summary of the page into the HTML for
 * crawlers. The attribute tells the stylesheet that React has taken over,
 * so the summary is hidden and the shopper sees only the live view.
 */
document.getElementById('root')?.setAttribute('data-seo-ready', 'true');

/**
 * Register the service worker.
 *
 * The registration is deliberately not awaited — the app must boot whether
 * or not the worker takes control, and a shopper in a market with no signal
 * should not stare at a blank screen while the registration times out.
 *
 * The worker only controls the page on the *second* visit, which is the
 * normal behaviour: the first visit fetches the shell from the network and
 * the worker caches it on the way out.
 */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // A failed registration only costs the offline support — the app
      // itself works fine without it.
    });
  });
}
