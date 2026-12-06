// The code that the template syntax demo shows. `build.mjs` runs the real compiler and codemod on
// it and writes their output to generated.json, which the demo and the host import.

/** The template of the demo component, in Veneer syntax: an array literal, an object literal and a
 * template string. */
export const TEMPLATE = `<Tags @tags={{["ember" "ssr"]}} />
<Greet @to={{name="Tom" lang="en"}} />
<Badge @label={{\`\${this.state.count} new\`}} />`

/** A stock Ember module, as an app has it before `veneer adopt`. */
export const STOCK = `import { array, hash } from '@ember/helper'

<template>
  <Tags @tags={{array "ember" "ssr"}} />
  <Greet @to={{hash name="Tom" lang="en"}} />
</template>
`
