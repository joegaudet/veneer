<?php

declare(strict_types=1);

namespace Veneer\Laravel;

/**
 * The Ember app redirected to a location that is not a path on this site, for example
 * "//evil.example/x". Veneer::render() refuses it: a redirect goes to a path on this site only.
 */
final class UnsafeRedirect extends VeneerException {}
