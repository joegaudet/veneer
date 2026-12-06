<!DOCTYPE html>
@if ($veneerLang === null)
<html>
@else
<html lang="{!! \Veneer\Laravel\Markup::attribute($veneerLang) !!}">
@endif
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
@if ($veneerHead->toHtml() !== '')
    {{ $veneerHead }}
@endif
@foreach ($veneerAssets['styles'] as $url)
    <link rel="stylesheet" href="{!! \Veneer\Laravel\Markup::attribute($url) !!}">
@endforeach
@foreach ($veneerAssets['scripts'] as $url)
    <script type="module" src="{!! \Veneer\Laravel\Markup::attribute($url) !!}"></script>
@endforeach
@if ($veneerAssets['head'] !== '')
    {!! $veneerAssets['head'] !!}
@endif
  </head>
@if ($veneerRootId === null)
  <body>{{ $veneerBody }}{{ $veneerState }}{!! $veneerAssets['body'] !!}</body>
@else
  <body><div id="{!! \Veneer\Laravel\Markup::attribute($veneerRootId) !!}">{{ $veneerBody }}</div>{{ $veneerState }}{!! $veneerAssets['body'] !!}</body>
@endif
</html>
