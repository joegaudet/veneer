<!DOCTYPE html>
<html lang="en">
  <head>{{ $veneerHead }}<script type="module" src="/build/app.js"></script></head>
  <body><p class="user">{{ $userName ?? "" }}</p><div id="app">{{ $veneerBody }}</div>{{ $veneerState }}</body>
</html>
