# veneer-rails

The Rails adapter of [Veneer](https://joegaudet.com/veneer/). A Rails controller loads the data
for a page and sends it to the Veneer render sidecar as props. The sidecar renders the Ember app
in Node. The gem writes the HTML and the state of the page into a Rails layout. The Ember app in
the browser reads the props from the page, so it does not fetch the data again.

> Veneer is not released. Do not use this gem in production yet.

## How it works

1. A browser requests a page from Rails, for example `/posts/1`.
2. The action loads the data and calls `render_veneer(props: { ... })`.
3. The gem sends a render request to the sidecar: `POST /render` with
   `{ "url": "/posts/1", "headers": { ... }, "props": { ... } }`.
4. The sidecar renders the Ember app for the URL and sends the result: the status, the HTML for
   the `<head>` and the `<body>`, the headers and the state.
5. The gem renders the layout with the HTML and a state tag,
   `<script type="application/json" id="veneer-state">`. The tag has the same bytes as
   `stateScript()` of `@veneer-ts/ssr`.

The render contract is in `packages/ssr/src/contract.ts` of the monorepo.

## Install

The gem is not on RubyGems.org. Add it from the monorepo to the `Gemfile` of your app:

```ruby
gem "veneer-rails", git: "https://github.com/joegaudet/veneer.git", glob: "ruby/veneer-rails/*.gemspec"
```

Then run `bundle install`.

The gem needs Ruby 3.2 or later and Rails 7.1 or later. The client (`Veneer::Client` and
`Veneer.state_tag`) uses the Ruby standard library only.

Start the render sidecar next to the Rails server. It is the `veneer-sidecar` command of
`@veneer-ts/ssr`:

```bash
npx veneer-sidecar dist/ssr/ssr.js --port 4300 --host 127.0.0.1
```

## Configure

Add `config/initializers/veneer.rb`:

```ruby
Veneer.configure do |config|
  config.sidecar_url = ENV.fetch("VENEER_URL", "http://127.0.0.1:4300")
  config.timeout = 2
  config.forward_headers = ["accept-language"]
  config.fallback = true
  config.layout = "veneer"
end
```

| Setting           | Default                                        | Description                                                                                                         |
| ----------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `sidecar_url`     | `ENV["VENEER_URL"]` or `http://127.0.0.1:4300` | The URL of the render sidecar.                                                                                      |
| `timeout`         | `2`                                            | The time limit in seconds for each step of a request to the sidecar: to connect, to send and to read.               |
| `forward_headers` | `["accept-language"]`                          | The request headers that go to the sidecar. The gem writes each name in lower case. No other header goes.           |
| `fallback`        | `true`                                         | When the sidecar is not available, render the page for the browser only. When `false`, raise `Veneer::Unavailable`. |
| `layout`          | `"veneer"`                                     | The layout of `render_veneer`. `"veneer"` is the layout of the gem.                                                 |

## The controller

Without Veneer, the action renders a Rails view, or the page of a client-only Ember app:

```ruby
class PostsController < ApplicationController
  def show
    @post = Post.find(params[:id])
    render
  end
end
```

With Veneer, the action sends the data to the Ember app as props:

```ruby
class PostsController < ApplicationController
  include Veneer::Rendering

  def show
    @post = Post.find(params[:id])
    render_veneer(props: { post: PostSerializer.new(@post) })
  end
end
```

`render_veneer(props: {}, status: nil, layout: Veneer.config.layout)`:

- `props`: the data of the page. Rails converts it with `as_json`, so it can hold models and
  serializers. The result must be a Hash.
- `status`: the HTTP status of the response. Without it, the status of the sidecar applies. For
  example, the sidecar sends 404 when no route of the Ember app matches the URL.
- `layout`: the layout. `false` renders no layout.

The sidecar gets `request.fullpath` as the URL, the request headers of `forward_headers`, and the
props. The gem adds the headers of the result to the response.

When the Ember app redirects, the sidecar sends status 302 and a `location` header. The action
then redirects to that location. The location must be a path on the same site: Rails refuses a
location on a different host (`allow_other_host: false`).

The Ember app reads the props with the `veneer` service of `@veneer-ts/ember`:

```ts
export default class PostRoute extends Route {
  @service declare veneer: VeneerService
  model({ id }: { id: string }) {
    return this.veneer.take<Post>('post') ?? this.store.findRecord('post', id)
  }
}
```

## The layout

The layout of the gem is `veneer`. It writes the head HTML of the sidecar in the `<head>`. It
writes the body HTML and the state tag in the `<body>`. The sidecar renders the app into the
`<body>`, so the `<body>` is the root element of the app.

The layout of the gem does not know the script and style tags of your Ember app. Put them in
`app/views/veneer/_assets.html.erb` of your app. The layout writes this partial in the `<head>`:

```erb
<%= javascript_include_tag "/assets/app.js", type: "module" %>
<%= stylesheet_link_tag "/assets/app.css" %>
```

To use a layout of your app, set `config.layout`, or give `layout:` to `render_veneer`. Write
the page in the layout with the helpers:

```erb
<!DOCTYPE html>
<html lang="en">
  <head>
    <%= veneer_head %>
    <%= javascript_include_tag "/assets/app.js", type: "module" %>
  </head>
  <body>
    <%= veneer_body %>
    <%= veneer_state %>
  </body>
</html>
```

- `veneer_head`: the HTML for the `<head>`: the title and the meta tags of the page.
- `veneer_body`: the HTML of the app. It is empty in the page for the browser (the fallback).
- `veneer_state`: the state tag. Put it after `veneer_body`.

`<%= yield %>` in a layout gives the body HTML and the state tag together.

## The fallback

When the sidecar is not available, `render_veneer` renders the page for the browser. The layout
gets an empty body and the state tag with the props. The Ember app then renders the page in the
browser from the props. The status is 200, or the `status:` of `render_veneer`. The gem writes a
warning to the Rails log.

The sidecar is not available when:

- the connection fails, for example because the sidecar does not run,
- the time limit (`timeout`) goes by,
- the sidecar sends a 5xx status,
- the answer does not keep the render contract.

When the sidecar refuses the request (a 4xx status), `render_veneer` raises `Veneer::RenderError`
with the message of the sidecar. A fallback does not help in this case: the request does not keep
the contract. Fix the code of the host.

To turn off the fallback, set `config.fallback = false`. `render_veneer` then raises
`Veneer::Unavailable`.

## The client

The client works without Rails:

```ruby
require "veneer"

client = Veneer::Client.new(sidecar_url: "http://127.0.0.1:4300", timeout: 2)
result = client.render(url: "/posts/1", headers: { "accept-language" => "en" }, props: { post: { title: "Hello" } })
result.status    # => 200
result.head      # => "<title>Hello</title>"
result.body      # => "<main>...</main>"
result.redirect? # => false
Veneer.state_tag(result.state) # => "<script type=\"application/json\" id=\"veneer-state\">...</script>"
client.healthy?  # => true when GET /health answers 200
```

`render` raises `Veneer::RenderError` for a 4xx status and `Veneer::Unavailable` for the other
failures. Both are kinds of `Veneer::Error`. The client opens a new connection for each request.
It does not use the HTTP proxy of the environment.

## Security

- Run the sidecar on a private address only, for example `127.0.0.1`. The sidecar trusts the
  host. The gem writes the HTML of the sidecar into the page as it is.
- The props are in the source of the page, in the state tag. Each user who can see the page can
  read them. Send only the data that the user may see. Do not send a secret, a token or the data
  of a different user.
- Only the headers of `forward_headers` go to the sidecar. Do not add `cookie` or
  `authorization`: load the data in Rails and send it as props.
- The state tag escapes `<`, `>`, `&`, U+2028 and U+2029, so a prop cannot close the tag.

## Tests

```bash
bundle config set --local path vendor/bundle
bundle install
bundle exec rake test
```

`rake test` needs no Node: a small HTTP server in the test process acts as the sidecar. The tests
of the concern boot a small Rails app. To test a different Rails version, set `RAILS_VERSION`, for
example `RAILS_VERSION="~> 7.1.0" bundle update`.

`bundle exec rake e2e` starts the real sidecar with the blog app of the tests of
`@veneer-ts/ssr`. It needs Node 24 on the `PATH` and the built packages: run `pnpm build` in the
root of the monorepo first. `VENEER_NODE` sets the node command. The task fails when it cannot
start the sidecar.

The expected state tags of the tests come from `stateScript()` in Node. To make them again, run
`bundle exec rake state_tag_fixtures` and copy the output into `test/support/state_tag_cases.rb`.

## License

MIT. See [LICENSE](LICENSE).
