/** The links to each step of the SSR demo, for a reader who opens the demo alone. */
export const NAV =
  '<nav class="demo-nav" aria-label="Steps">' +
  [1, 2, 3, 4].map(n => `<a href="/ssr/${n}">Step ${n}</a>`).join('') +
  '</nav>'
