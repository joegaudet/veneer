// The card of the args demo: a template-only component that shows its named args.
import { template } from '@ember/template-compiler/runtime'

export const Card = template(
  '<p class="card">size: {{@size}}, tone: {{@tone}}, extra: {{@extra}}</p>',
)
