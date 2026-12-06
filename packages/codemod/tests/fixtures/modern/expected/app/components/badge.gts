import Component from '@glimmer/component';

interface BadgeSignature {
  Args: { role: string; style?: { color: string } };
  Blocks: { default: [{ label: string; tone: string }] };
}

export default class Badge extends Component<BadgeSignature> {
  get label(): string {
    return this.args.role.toUpperCase();
  }

  <template>
    <span class="badge">
      {{yield { label: this.label, tone: "info" }}}
    </span>
  </template>
}
