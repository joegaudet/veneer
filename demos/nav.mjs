/** The links to the steps of a demo, for a reader who opens the demo alone. */
export const navFor = (path, steps = 4) =>
  '<nav class="demo-nav" aria-label="Steps">' +
  Array.from({ length: steps }, (_, i) => `<a href="/${path}/${i + 1}">Step ${i + 1}</a>`).join(
    '',
  ) +
  '</nav>'
