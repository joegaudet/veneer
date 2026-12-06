; Veneer additions, appended after upstream queries/glimmer/highlights.scm
(pair key: (property_identifier) @property)
(pair key: (string_literal) @property)
(template_literal) @string
(template_substitution ["${" "}"] @punctuation.special)
(array_literal ["[" "]"] @punctuation.bracket)
(object_literal ["{" "}"] @punctuation.bracket)
(hash_literal ["(" ")"] @punctuation.bracket)
