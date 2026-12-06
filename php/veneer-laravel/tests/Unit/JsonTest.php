<?php

declare(strict_types=1);

// Json::stringify(): the JSON of JSON.stringify() in Node, for the same JSON value. The cases
// with the expected text from Node are in tests/Fixtures/json.php.

use Illuminate\Contracts\Support\Arrayable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Veneer\Laravel\Json;

enum Shade: string
{
    case Dark = 'dark';
}

enum Size
{
    case Large;
}

it('writes the bytes of JSON.stringify in Node', function (mixed $value, string $json) {
    expect(Json::stringify($value))->toBe($json);
})->with(fixtureCases('json', ['value', 'json']));

it('writes an empty array as a list and an empty stdClass as an object', function () {
    expect(Json::stringify(['list' => [], 'object' => new stdClass]))->toBe('{"list":[],"object":{}}');
});

it('writes a JsonSerializable object as json_encode does', function () {
    $value = new class implements JsonSerializable
    {
        public function jsonSerialize(): mixed
        {
            return ['n' => 1.0, 'tags' => collect(['a', 'b'])];
        }
    };

    expect(Json::stringify(['post' => $value]))->toBe('{"post":{"n":1,"tags":["a","b"]}}');
});

it('writes an Arrayable object with its toArray()', function () {
    $value = new class implements Arrayable
    {
        public function toArray(): array
        {
            return ['title' => 'Shown', 'presented' => true];
        }
    };

    expect(Json::stringify($value))->toBe('{"title":"Shown","presented":true}');
});

it('writes a collection, a date and a backed enum as Laravel writes them', function () {
    $value = [
        'list' => new Collection([1, 2]),
        'map' => new Collection(['a' => 1]),
        'at' => Carbon::parse('2026-12-05T09:30:00Z'),
        'shade' => Shade::Dark,
    ];

    expect(Json::stringify($value))
        ->toBe('{"list":[1,2],"map":{"a":1},"at":"2026-12-05T09:30:00.000000Z","shade":"dark"}');
});

it('writes an Eloquent model and an API resource as Laravel writes them', function () {
    $post = new class(['id' => 3, 'title' => 'From Laravel', 'secret' => 'x']) extends Model
    {
        protected $guarded = [];

        protected $hidden = ['secret'];
    };
    $resource = new class($post) extends JsonResource
    {
        public function toArray(Request $request): array
        {
            return ['title' => $this->title, 'path' => $request->getPathInfo()];
        }
    };

    expect(Json::stringify(['post' => $post]))->toBe('{"post":{"id":3,"title":"From Laravel"}}')
        ->and(Json::object($resource, 'the props of a page'))->toBe(['title' => 'From Laravel', 'path' => '/']);
});

it('writes the public properties of a plain object', function () {
    $value = new class
    {
        public string $title = 'Hello';

        protected string $secret = 'no';
    };

    expect(Json::stringify($value))->toBe('{"title":"Hello"}');
});

it('refuses a value that is not JSON', function (mixed $value) {
    expect(fn () => Json::stringify($value))->toThrow(JsonException::class);
})->with([
    'NaN' => [NAN],
    'infinity' => [INF],
    'negative infinity' => [['n' => -INF]],
    'bytes that are not UTF-8' => ["\xff"],
    'a lone surrogate, as CESU-8 bytes' => ["a\xed\xa0\x80b"],
    'a key that is not UTF-8' => [["\xff" => 1]],
    'an enum with no value' => [Size::Large],
    'a resource' => [fn () => STDIN],
]);

it('plain() gives arrays, stdClass objects and scalars', function () {
    $plain = Json::plain(['a' => new Collection([1]), 'b' => (object) ['c' => Shade::Dark], 'd' => 1.5]);

    expect($plain)->toEqual(['a' => [1], 'b' => (object) ['c' => 'dark'], 'd' => 1.5]);
});
