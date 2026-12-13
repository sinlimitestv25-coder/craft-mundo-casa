# Craft Mundo Casa

Juego 3D de bloques tipo Minecraft para el navegador (Three.js).

- Primera y tercera persona (F5 o V), romper y colocar bloques.
- Mano con herramienta, inventario de materiales y crafteo (tecla C): palos, pico y hacha.
- Piedra y ladrillo exigen pico. Monstruos simples a los que se puede pegar.

`index.html` es el juego completo en un solo archivo. En Vercel se sirve tal cual: importa el repo con Framework Preset "Other", sin build command.

Para regenerarlo desde el código fuente: `npm install && npm run build:game`.

## En el celular
- Al tocar tu usuario se pide pantalla completa y orientación horizontal (Android/Chrome).
- Se puede instalar como app (manifest + service worker): en Android, "Instalar app"; en iPhone, Compartir → "Añadir a pantalla de inicio".
- Si el teléfono está en vertical, se muestra un aviso para girarlo.
