import NavBar from '../components/nav-bar';

<template>
  <NavBar @links={{array "home" "about"}} />
  {{outlet}}
</template>
