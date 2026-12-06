import NavBar from '../components/nav-bar';

<template>
  <NavBar @links={{["home", "about"]}} />
  {{outlet}}
</template>
