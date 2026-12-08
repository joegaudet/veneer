<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use Closure;
use InvalidArgumentException;

/**
 * A server function that Veneer::function() declared: its name in kebab case, the JSON Schema of
 * its args and of its result, and the code that runs it.
 */
final class ServerFunction
{
    /** The JSON Schema of the result. With no returns(), the function returns null. */
    public array $result = ['type' => 'null'];

    /**
     * @param  string  $name  the name in kebab case, for example "create-comment"
     * @param  array  $args  the JSON Schema of the args: an object schema
     * @param  Closure  $run  fn (Request $request, array $args): mixed
     */
    public function __construct(public readonly string $name, public readonly array $args, public readonly Closure $run) {}

    /**
     * The rules of the result. An array of rules (['id' => 'required|integer']) gives an object;
     * one rule ('integer', or ['nullable', 'string']) gives one value. See Rules::schema().
     *
     * @throws InvalidArgumentException for a rule that cannot convert to the JSON Schema of the manifest
     */
    public function returns(array|string $rules): self
    {
        try {
            $this->result = Rules::schema($rules);
        } catch (InvalidArgumentException $error) {
            throw new InvalidArgumentException('the result of the server function '.Names::kebabToSnake($this->name).": {$error->getMessage()}", 0, $error);
        }

        return $this;
    }
}
