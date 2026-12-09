import { createApp } from 'vue';
import App from './App.vue';

const param = new URLSearchParams(window.location.search).get('demo');
createApp(App, {
  demo: param === '1' || param === 'noat' || param === 'web' || param === '5g',
  demoNoAt: param === 'noat',
  demoWeb: param === 'web',
  demo5g: param === '5g',
}).mount('#app');
