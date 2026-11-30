# Publicar y usar el demo

## Publicación con GitHub Pages

Esta carpeta está preparada para ser la raíz de un repositorio GitHub. El sitio funciona como página estática; GitHub Actions consulta la API en un servidor de GitHub, guarda la última respuesta válida en `data/quotes.json` y publica el sitio.

1. Crea un repositorio nuevo en GitHub y sube el contenido de esta carpeta a la rama `main`.
2. En **Settings → Secrets and variables → Actions**, crea estos secretos del repositorio:
   - `BVC_API_EMAIL`: usuario/correo de la API de prueba.
   - `BVC_API_PASSWORD`: clave de la API de prueba.
3. En **Settings → Pages**, elige **GitHub Actions** como origen de publicación.
4. En **Actions**, ejecuta una vez **Update BVC quotes and publish demo** con **Run workflow**.
5. Abre el enlace publicado que GitHub mostrará en el entorno `github-pages`.

El flujo también intenta actualizar de lunes a viernes a las 13:35 hora de Caracas. Si una consulta de la BVC falla, no reemplaza `data/quotes.json`: la web conserva el último snapshot exitoso y enseña su fecha. El horario automático puede retrasarse por la cola de GitHub Actions; **Run workflow** permite volver a publicarlo manualmente.

## Demostración local

1. Copia `.env.example` como `.env` y coloca las credenciales en `BVC_API_EMAIL` y `BVC_API_PASSWORD`.
2. Haz doble clic en `INICIAR_DEMO.bat`.
3. Abre `http://localhost:3000` y deja abierta la ventana del servidor.

## Límites

- Las operaciones de compra/venta son una simulación local; no se ejecutan en la bolsa.
- El snapshot y el sitio publicado son públicos. Confirma con la BVC que tu acceso de prueba permite publicar sus datos a los asistentes del curso.
- La API descrita no incluye el sector económico en el resumen de cotizaciones; se mostrará «Sin clasificar» hasta tener una fuente autorizada para ese dato.
- Al fallar el API, el dato visible puede ser de una sesión anterior. La fecha de sesión se presenta en la página.
