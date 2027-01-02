// Lightweight compatibility polyfills for older Smart TV browsers
// (Samsung Tizen, LG webOS, Android TV WebViews, older Chrome/Safari).

(function installCompatibilityPolyfills() {
  // globalThis (Chrome < 71, Safari < 12.1)
  if (typeof globalThis === 'undefined') {
    const g =
      typeof window !== 'undefined'
        ? window
        : typeof self !== 'undefined'
          ? self
          : typeof global !== 'undefined'
            ? global
            : null;
    if (g) {
      try {
        (g as unknown as { globalThis: unknown }).globalThis = g;
      } catch {
        // ignore
      }
    }
  }

  // Object.hasOwn (Chrome < 93, Safari < 15.4)
  if (typeof (Object as { hasOwn?: unknown }).hasOwn !== 'function') {
    Object.defineProperty(Object, 'hasOwn', {
      value(obj: object, prop: PropertyKey) {
        return Object.prototype.hasOwnProperty.call(obj, prop);
      },
      configurable: true,
      writable: true,
    });
  }

  // Promise.allSettled (Chrome < 76, Safari < 13)
  if (typeof Promise !== 'undefined' && typeof Promise.allSettled !== 'function') {
    Object.defineProperty(Promise, 'allSettled', {
      value(promises: Iterable<unknown>) {
        return Promise.all(
          Array.from(promises, (p) =>
            Promise.resolve(p).then(
              (value) => ({ status: 'fulfilled' as const, value }),
              (reason) => ({ status: 'rejected' as const, reason })
            )
          )
        );
      },
      configurable: true,
      writable: true,
    });
  }

  // Array.prototype.at (Chrome < 92, Safari < 15.4)
  if (typeof Array.prototype.at !== 'function') {
    Object.defineProperty(Array.prototype, 'at', {
      value(this: unknown[], n: number) {
        const len = this.length;
        let idx = Math.trunc(n) || 0;
        if (idx < 0) idx += len;
        if (idx < 0 || idx >= len) return undefined;
        return this[idx];
      },
      configurable: true,
      writable: true,
    });
  }

  // String.prototype.at (Chrome < 92, Safari < 15.4)
  if (typeof String.prototype.at !== 'function') {
    Object.defineProperty(String.prototype, 'at', {
      value(this: string, n: number) {
        const len = this.length;
        let idx = Math.trunc(n) || 0;
        if (idx < 0) idx += len;
        if (idx < 0 || idx >= len) return undefined;
        return this.charAt(idx);
      },
      configurable: true,
      writable: true,
    });
  }

  // String.prototype.replaceAll (Chrome < 85, Safari < 13.1)
  if (typeof String.prototype.replaceAll !== 'function') {
    Object.defineProperty(String.prototype, 'replaceAll', {
      value(this: string, search: string | RegExp, replacement: string | ((...args: string[]) => string)) {
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError('replaceAll must be called with a global RegExp');
          }
          return this.replace(search, replacement as string);
        }
        return this.split(String(search)).join(String(replacement));
      },
      configurable: true,
      writable: true,
    });
  }
})();
