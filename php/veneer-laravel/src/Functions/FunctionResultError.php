<?php

declare(strict_types=1);

namespace Veneer\Laravel\Functions;

use Veneer\Laravel\VeneerException;

/** A value of a function that does not match its result schema. The answer is 500. */
final class FunctionResultError extends VeneerException {}
