/** Writes each page as plain HTML, so that it can be read before, or without, JavaScript. */
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const SITE = process.env.SITE_URL ?? "https://dialtone.edycu.dev";
/** What `public/og.jpg` shows. */
const PICTURE = "A telephone, a brass key and three paper slips. Pay Mama 5 is stamped CLEARED, new payee Kevin is stamped HOLDING, and Pay Kevin 1 is stamped REFUSED.";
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
    `<meta property="og:site_name" content="Dialtone" />`,
    `<meta name="author" content="Edy Cu" />`,
    `<meta property="og:image" content="${SITE}/og.jpg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${PICTURE}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${SITE}/og.jpg" />`,
    `<meta name="twitter:image:alt" content="${PICTURE}" />`,
  ].join("\n    ");
  const page = template.replace("<!--head-->", () => head).replace("<!--app-->", () => render(path));
  writeFileSync(at(`dist/${path === "/" ? "index" : path.slice(1)}.html`), page);
}
// Vercel shows this page for an address that does not exist. It needs no script.
const lost = `<main class="page"><header class="page__head"><h1>Wrong number.</h1><p>Nobody answers at this address.</p></header><a class="button button--main" href="/">Hang up, and go home</a></main>`;
const head = `<title>Wrong number, Dialtone</title>\n    <meta name="robots" content="noindex" />`;
const SCRIPTED = ["<script", "<noscript", 'rel="modulepreload"'];
const page = template.split("\n").filter((line) => !SCRIPTED.some((tag) => line.includes(tag))).join("\n")
  .replace("<!--head-->", head).replace("<!--app-->", lost);
if (!page.includes("Wrong number.") || !page.includes('rel="stylesheet"')) throw new Error("The 404 page lost its text or its styles");
writeFileSync(at("dist/404.html"), page);
// The architecture picture, as a page. In the repository its links are relative; here they go to GitHub.
const SOURCE = "https://github.com/edycutjong/dialtone/blob/main/";
const picture = readFileSync(at("../../docs/architecture.html"), "utf8");
writeFileSync(at("dist/architecture.html"), picture.replaceAll('href="../', `href="${SOURCE}`));
rmSync(at("dist-server"), { recursive: true });
