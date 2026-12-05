// Pagina de teste do avatar: abra /machina-preview.html no endereco do frontend.
import { createMachinaAvatar } from './lib/machinaAvatar';

const stage = document.getElementById('stage') as HTMLElement;
const msg = document.getElementById('msg') as HTMLElement;
const button = document.getElementById('toggle') as HTMLButtonElement;

let on = false;
const avatar = createMachinaAvatar(stage, {
  onReady: () => {
    msg.textContent = 'Mova o mouse: o Machina acompanha.';
  },
  onError: (error) => {
    msg.textContent = 'Erro ao carregar o modelo: ' + String(error);
  },
});

button.addEventListener('click', () => {
  on = !on;
  avatar.setActive(on);
  button.textContent = on ? 'Parar "pensando"' : 'Simular "pensando"';
});
