/** The site that frames the demos. A demo that a reader opens alone links back to it. */
export const SITE = 'https://ember-workbench.dev/veneer/demos/'

/**
 * The bar of a demo page: a link to the list of demos, then a link to each step. The site link
 * opens in the whole window (`_top`), also when the demo is in the frame of its explainer.
 */
export const navFor = (path, steps = 4) =>
  '<nav class="demo-nav" aria-label="Steps">' +
  `<a class="demo-home" href="${SITE}" target="_top">Veneer demos</a>` +
  Array.from({ length: steps }, (_, i) => `<a href="/${path}/${i + 1}">Step ${i + 1}</a>`).join(
    '',
  ) +
  '</nav>'
