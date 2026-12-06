<?php

declare(strict_types=1);

// `composer fixtures`: prints the expected strings of the fixture cases in this folder, from
// Node: stateScript(), islandMarkup() and pageHtml() of the built @veneer-ts/ssr, and
// JSON.stringify().
// Copy each string into its fixture file. This needs Node 24 on the PATH (VENEER_NODE sets the
// node command) and the built packages (pnpm build in the root of the monorepo; VENEER_ROOT sets
// the root).

// The inputs go to Node as the JSON of json_encode. Its floats must be exact.
ini_set('serialize_precision', '-1');

$root = getenv('VENEER_ROOT') ?: dirname(__DIR__, 4);
$index = "{$root}/packages/ssr/dist/index.js";
if (! is_file($index)) {
    fwrite(STDERR, "{$index} is not there. Run pnpm build in {$root}.\n");
    exit(1);
}

/** The props of a case: the props of an island are an object, so `[]` is `{}`. */
$object = fn (mixed $props) => $props === [] ? new stdClass : $props;
$files = ['state-scripts' => 'script', 'island-markup' => 'markup', 'json' => 'json', 'page-html' => 'html'];
$cases = array_map(fn (string $file) => require __DIR__."/{$file}.php", array_combine(array_keys($files), array_keys($files)));
$input = [
    'states' => array_values(array_map(fn (array $case) => $case['state'], $cases['state-scripts'])),
    'islands' => array_values(array_map(
        fn (array $case) => ['name' => $case['name'], 'props' => $object($case['props']), 'body' => $case['body']],
        $cases['island-markup'],
    )),
    'values' => array_values(array_map(fn (array $case) => $case['value'], $cases['json'])),
    'pages' => array_values(array_map(fn (array $case) => ['page' => $case['page'], 'options' => (object) $case['options']], $cases['page-html'])),
];

$script = <<<'JS'
    import { readFileSync } from 'node:fs'
    const { stateScript, islandMarkup, pageHtml } = await import(process.env.VENEER_INDEX)
    const input = JSON.parse(readFileSync(0, 'utf8'))
    process.stdout.write(JSON.stringify({
      'state-scripts': input.states.map(state => stateScript(state)),
      'island-markup': input.islands.map(island => islandMarkup(island)),
      json: input.values.map(value => JSON.stringify(value)),
      'page-html': input.pages.map(({ page, options }) => pageHtml(page, options)),
    }))
    JS;
$node = getenv('VENEER_NODE') ?: 'node';
$process = proc_open(
    [$node, '--input-type=module', '-e', $script],
    [0 => ['pipe', 'r'], 1 => ['pipe', 'w']],
    $pipes,
    null,
    [...getenv(), 'VENEER_INDEX' => 'file://'.$index],
);
fwrite($pipes[0], json_encode($input, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION));
fclose($pipes[0]);
$output = stream_get_contents($pipes[1]);
if (proc_close($process) !== 0) {
    fwrite(STDERR, "node failed\n");
    exit(1);
}

/**
 * The string as a PHP string literal. Printable ASCII with no single quote is in single quotes, as
 * Pint writes it. Other strings are in double quotes, with \n, \t, \r, and \u{...} for each other
 * character that is not printable ASCII.
 */
function literal(string $text): string
{
    if (preg_match('/\\A[\\x20-\\x7E]*\\z/', $text) === 1 && ! str_contains($text, "'")) {
        return "'".str_replace('\\', '\\\\', $text)."'";
    }
    $escaped = '';
    foreach (mb_str_split($text) as $char) {
        $code = mb_ord($char);
        $escaped .= match (true) {
            $char === '\\', $char === '"', $char === '$' => '\\'.$char,
            $char === "\n" => '\\n',
            $char === "\t" => '\\t',
            $char === "\r" => '\\r',
            $code >= 0x20 && $code < 0x7F => $char,
            default => sprintf('\\u{%X}', $code),
        };
    }

    return '"'.$escaped.'"';
}

foreach (json_decode($output, true, 512, JSON_THROW_ON_ERROR) as $file => $strings) {
    echo "== tests/Fixtures/{$file}.php\n";
    foreach (array_combine(array_keys($cases[$file]), $strings) as $name => $string) {
        echo "'{$name}':\n    '{$files[$file]}' => ".literal($string).",\n";
    }
}
