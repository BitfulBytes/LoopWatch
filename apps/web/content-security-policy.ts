import type { Plugin } from "vite";

/**
 * Writes a content security policy into the built page. The browser then refuses to run code that did not
 * come with the page, and to load from or send to any address other than the page's own, so what is in a
 * transcript cannot leave through a mistake. GitHub Pages cannot send headers, so it is a `meta` element.
 *
 * Only for builds, because Vite's development server needs what this blocks.
 */
export function contentSecurityPolicy(): Plugin {
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (html) => [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: policyFor(html) },
          // It only covers what comes after it.
          injectTo: "head-prepend",
        },
      ],
    },
  };
}

/** Allows the inline scripts of this page by their hash, and no others. */
export function policyFor(html: string): string {
  const inlineScripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)].map(
    ([, code = ""]) => `'sha256-${new Bun.CryptoHasher("sha256").update(code).digest("base64")}'`,
  );
  return [
    "default-src 'none'",
    ["script-src 'self'", ...inlineScripts].join(" "),
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}
