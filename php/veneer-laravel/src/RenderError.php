<?php

declare(strict_types=1);

namespace Veneer\Laravel;

/**
 * The sidecar refused the request with a 4xx status, for example 400 when the request does not
 * keep the contract, or 404 for an island that the sidecar does not have. The message is the
 * message of the sidecar. A fallback does not help: fix the code of the host.
 */
final class RenderError extends VeneerException {}
