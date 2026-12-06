<?php

declare(strict_types=1);

namespace Workbench\App;

use JsonSerializable;

/** An object as a presenter or an API resource gives it: Veneer writes its jsonSerialize(). */
final class PostPresenter implements JsonSerializable
{
    public function __construct(private readonly string $title) {}

    public function jsonSerialize(): array
    {
        return ['title' => $this->title, 'presented' => true];
    }
}
