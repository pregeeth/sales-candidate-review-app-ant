import type { User } from "../db.ts";
import { html, type Safe } from "./html.ts";

export function page(o: { title: string; user?: User; body: Safe; wide?: boolean }): string {
  const nav =
    o.user?.role === "admin"
      ? html`<a href="/admin">Candidates</a><a href="/admin/rubric">Rubric</a><a href="/admin/reset">Reset a password</a><a href="/account">Account</a>`
      : o.user
        ? html`<a href="/apply">My application</a><a href="/account">Account</a>`
        : html`<a href="/login">Log in</a>`;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${o.title} · StoryBridge hiring</title>
<link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/style.css"><script src="/app.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="bar">
<a class="brand" href="/"><img src="/favicon.svg" alt="" width="26" height="26">StoryBridge <span>hiring</span></a>
<nav>${nav}${o.user && html`<form method="post" action="/logout"><button class="link">Log out</button></form>`}</nav>
</div></header>
<main id="main" class="${o.wide ? "wide" : ""}">${o.body}</main>
</body></html>`.toString();
}

export const errorBox = (message?: string) => message && html`<p class="notice bad" role="alert">${message}</p>`;
