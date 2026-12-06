<?php

declare(strict_types=1);

namespace Veneer\Laravel;

use RuntimeException;
use Throwable;

/** The base class of the errors of Veneer. */
class VeneerException extends RuntimeException
{
    /**
     * @param  int|null  $status  the HTTP status of the answer of the sidecar, or null when there is no answer
     */
    public function __construct(string $message, public readonly ?int $status = null, ?Throwable $previous = null)
    {
        parent::__construct($message, 0, $previous);
    }
}
