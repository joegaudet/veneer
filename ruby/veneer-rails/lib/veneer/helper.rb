# frozen_string_literal: true

module Veneer
  # The layout helpers. Veneer::Rendering adds them to the views of the controller. Use them in
  # the layout of your app:
  #
  #   <head><%= veneer_head %></head>
  #   <body><%= veneer_body %><%= veneer_state %></body>
  #
  # Each helper gives an empty string when the action did not call render_veneer.
  module Helper
    # The HTML for the <head> from the sidecar: the title and the meta tags of the page.
    def veneer_head
      page = veneer_current_page
      page ? page.head.html_safe : "".html_safe
    end

    # The HTML of the app from the sidecar. In the page for the browser (the fallback), it is
    # empty: the Ember app renders the page in the browser.
    def veneer_body
      page = veneer_current_page
      page ? page.body.html_safe : "".html_safe
    end

    # The state tag: <script type="application/json" id="veneer-state">. The Ember app reads the
    # props from it. Put it in the <body>, after veneer_body.
    def veneer_state
      page = veneer_current_page
      page ? Veneer.state_tag(page.state) : "".html_safe
    end

    private

    def veneer_current_page
      veneer_page if respond_to?(:veneer_page)
    end
  end
end
