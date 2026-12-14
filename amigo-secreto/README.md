# Amigo secreto

Sorteo familiar con un link personal por persona: abre un sobre con el nombre que le tocó, ve la lista de deseos de esa persona y escribe la suya.

## Subirlo a Vercel

1. Sube esta carpeta a un repo de GitHub e impórtalo en Vercel (New Project). Next.js se detecta solo.
2. En el proyecto de Vercel: **Storage → Upstash (Redis) → Create/Connect**. Eso agrega `KV_REST_API_URL` y `KV_REST_API_TOKEN` sin hacer nada más.
3. **Settings → Environment Variables**: agrega `ADMIN_KEY` con una clave que solo tú sepas.
4. Haz **Redeploy** para que tome las variables.

## Usarlo

1. Entra a `tu-sitio.vercel.app/admin` y pon tu `ADMIN_KEY`.
2. Escribe los nombres (uno por línea), fecha, presupuesto y hasta cuándo hay para poner listas.
3. En "quiénes no se pueden tocar" pon parejas o a quien ayuda a alguien mayor, así: `Mamá - Papá`.
4. Toca **Hacer el sorteo** y luego el botón de WhatsApp de cada persona: abre WhatsApp con el mensaje y su link listos.

Notas:
- Nadie, ni la organizadora, ve en la página de admin quién le tocó a quién. Solo no abras los links de otros.
- Si vuelves a sortear, los links siguen siendo los mismos y las listas se conservan.
- En la página de admin ves quién ya llenó su lista.

## En local

```
npm install
ADMIN_KEY=prueba npm run dev
```
Sin Upstash, los datos se guardan en memoria (solo para probar).
