import { module, test } from 'qunit';
import { setupRenderingTest } from 'ember-qunit';
import { render } from '@ember/test-helpers';
import { hash } from '@ember/helper';
import Badge from 'modern-app/components/badge';

module('Integration | Component | badge', function (hooks) {
  setupRenderingTest(hooks);

  test('it yields the label', async function (assert) {
    await render(<template>
      <Badge @role="admin" as |b|>{{b.label}}</Badge>
      {{#let (hash a=1) as |h|}}{{h.a}}{{/let}}
    </template>);
    assert.dom('.badge').hasText('ADMIN');
  });
});
