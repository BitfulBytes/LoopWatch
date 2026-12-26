import { expect, test } from "bun:test";
import { policyFor } from "./content-security-policy.ts";

const page = (script: string) =>
  `<head><script>${script}</script><script type="module" src="/main.js"></script></head>`;

test("allows only the page's own files", () => {
  const policy = policyFor("");

  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("script-src 'self';");
  expect(policy).not.toMatch(/unsafe|https?:|\*/);
  // Falls back to 'none', so the page cannot send anything, not even to its own site.
  expect(policy).not.toContain("connect-src");
});

test("allows an inline script by its hash", () => {
  // printf 'alert(1)' | openssl dgst -sha256 -binary | base64
  expect(policyFor(page("alert(1)"))).toContain(
    "script-src 'self' 'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI=';",
  );
});
