import { DOCUMENT } from '@angular/common';
import { DestroyRef, effect, inject } from '@angular/core';

const JSON_LD_ID = 'jsonld-site';

/**
 * Publishes the schema.org graph of the current page in <head> (also in the prerendered HTML) and removes it when the page is left.
 * Call it from the page component's constructor: the graph and the copy it is built from then stay in that page's lazy chunk,
 * out of the initial bundle. `build` may read signals; the script is rewritten when they change.
 */
export function publishJsonLd(build: () => Record<string, unknown>): void {
  const document = inject(DOCUMENT);
  effect(() => {
    // Static, trusted data; "<" is escaped so the payload can never close the script element.
    const json = JSON.stringify(build()).replace(/</g, '\\u003c');
    let script = document.getElementById(JSON_LD_ID);
    if (!script) {
      script = document.createElement('script');
      script.id = JSON_LD_ID;
      script.setAttribute('type', 'application/ld+json');
      document.head.appendChild(script);
    }
    script.textContent = json;
  });
  inject(DestroyRef).onDestroy(() => document.getElementById(JSON_LD_ID)?.remove());
}
