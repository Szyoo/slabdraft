import { mount } from 'svelte';
import App from './ui/App.svelte';
import './ui/style.css';

const target = document.getElementById('app');
if (!target) throw new Error('缺少挂载节点 #app');
mount(App, { target });
