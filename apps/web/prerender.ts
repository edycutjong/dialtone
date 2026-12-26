/** Writes each page as plain HTML, so that it can be read before, or without, JavaScript. */
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const SITE = process.env.SITE_URL ?? "https://dialtone.edycu.dev";
const at = (path: string) => new URL(path, import.meta.url);
const { ROUTES, render } = await import(at("dist-server/prerender.js").href) as typeof import("./src/prerender.tsx");
const template = readFileSync(at("dist/index.html"), "utf8");

for (const [path, { title, description }] of Object.entries(ROUTES)) {
  const head = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}" />`,
    `<link rel="canonical" href="${SITE}${path}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${SITE}${path}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:image" content="${SITE}/og.jpg" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
  const page = template.replace("<!--head-->", () => head).replace("<!--app-->", () => render(path));
  writeFileSync(at(`dist/${path === "/" ? "index" : path.slice(1)}.html`), page);
}
rmSync(at("dist-server"), { recursive: true });
