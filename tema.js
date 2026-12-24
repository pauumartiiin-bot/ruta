// Modo claro u oscuro. Se carga antes que nada, para que la app no parpadee en claro al abrirse.
// Lo elegido se guarda en este dispositivo; «auto» (o nada) sigue al del móvil.
(() => {
  const CLAVE = 'ruta_tema';
  const sistema = matchMedia('(prefers-color-scheme: dark)');
  let elegido = 'auto';
  try { elegido = localStorage.getItem(CLAVE) || 'auto'; } catch { /* modo privado: sigue al móvil */ }
  if (!['auto', 'claro', 'oscuro'].includes(elegido)) elegido = 'auto';

  const actual = () => (elegido !== 'auto' ? elegido : sistema.matches ? 'oscuro' : 'claro');
  function aplicar() {
    document.documentElement.dataset.tema = actual();
    document.querySelector('meta[name="theme-color"]').content = actual() === 'oscuro' ? '#0d1418' : '#eef3f4';
    dispatchEvent(new Event('tema'));
  }
  sistema.addEventListener('change', aplicar);
  window.tema = {
    actual,
    elegido: () => elegido,
    elegir(cual) {
      elegido = cual;
      try { cual === 'auto' ? localStorage.removeItem(CLAVE) : localStorage.setItem(CLAVE, cual); } catch { /* vale para esta sesión */ }
      aplicar();
    },
  };
  aplicar();
})();
