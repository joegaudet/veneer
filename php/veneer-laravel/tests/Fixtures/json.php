<?php

declare(strict_types=1);

// The cases of Json::stringify(). Each case is a value and the text that JSON.stringify() of
// Node writes for the same JSON value. Json::stringify() must give the same bytes: the numbers
// in the form of JavaScript, and the keys of an object in the order of JavaScript.
//
// To make the text again, run `composer fixtures` (Node 24 on the PATH). It prints the text of
// each case as a PHP string. Copy it into this file.

return [
    'integers' => [
        'value' => [0, -1, 42, 9007199254740991, -9007199254740991],
        'json' => '[0,-1,42,9007199254740991,-9007199254740991]',
    ],
    'floats with no fraction' => [
        'value' => [1.0, -2.0, 100.0, 1e16],
        'json' => '[1,-2,100,10000000000000000]',
    ],
    'floats with a fraction' => [
        'value' => [0.5, -1.5, 123.456, 0.1 + 0.2, 4.35],
        'json' => '[0.5,-1.5,123.456,0.30000000000000004,4.35]',
    ],
    'large floats' => [
        'value' => [1e20, 1.2345678901234568e20, 1e21, 1.5e300, PHP_FLOAT_MAX],
        'json' => '[100000000000000000000,123456789012345680000,1e+21,1.5e+300,1.7976931348623157e+308]',
    ],
    'small floats' => [
        'value' => [1e-6, 1.234e-6, 1e-7, -1.5e-10, 5e-324, 2.2250738585072014e-308],
        'json' => '[0.000001,0.000001234,1e-7,-1.5e-10,5e-324,2.2250738585072014e-308]',
    ],
    'negative zero' => [
        'value' => [-0.0],
        'json' => '[0]',
    ],
    'integer keys' => [
        'value' => ['b' => 1, '2' => 'two', '0' => 'zero', 'a' => 2],
        'json' => '{"0":"zero","2":"two","b":1,"a":2}',
    ],
    'keys that are not indexes' => [
        'value' => ['-1' => 'a', '4294967295' => 'b', '01' => 'c', '4294967294' => 'd', '1.5' => 'e'],
        'json' => '{"4294967294":"d","-1":"a","4294967295":"b","01":"c","1.5":"e"}',
    ],
    'integer keys of a stdClass' => [
        'value' => json_decode('{"z":1,"5":2,"1":3}'),
        'json' => '{"1":3,"5":2,"z":1}',
    ],
    'an array with gaps is an object' => [
        'value' => [1 => 'a', 2 => 'b'],
        'json' => '{"1":"a","2":"b"}',
    ],
    'strings' => [
        'value' => ['a/b', "\u{7f}", "caf\u{e9}", '</script>', "\u{2028}"],
        'json' => "[\"a/b\",\"\u{7F}\",\"caf\u{E9}\",\"</script>\",\"\u{2028}\"]",
    ],
];
