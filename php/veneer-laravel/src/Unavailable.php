<?php

declare(strict_types=1);

namespace Veneer\Laravel;

/**
 * The sidecar did not render the page or the island. The cause is one of these:
 *
 * - The connection failed, for example because the sidecar does not run.
 * - The time limit (`veneer.timeout`) went by.
 * - The sidecar answered with a status that is not 200 or 4xx, for example 500.
 * - The answer does not keep the render contract, for example a body that is not JSON.
 *
 * When `veneer.fallback` is true, the page or the island renders in the browser only.
 */
final class Unavailable extends VeneerException {}
