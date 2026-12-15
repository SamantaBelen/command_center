# Amigo secreto

Sorteo familiar con un link personal por persona: abre un sobre con el nombre que le tocó, ve la lista de deseos de esa persona y escribe la suya.

## Subirlo a Vercel

1. En Vercel (New Project) importa el repo y pon **Root Directory = `amigo-secreto`**. Next.js se detecta solo.
2. **Base de datos (Supabase):** en tu proyecto de Supabase, abre el **SQL Editor** y corre:

   ```sql
   create table if not exists amigo_kv (
     key text primary key,
     value jsonb
   );
   ```

   **Para las fotos** (opcional pero recomendado): en Supabase → **Storage → New bucket**, crea un bucket **público** llamado `amigo`. (Si usas otro nombre, pon `SUPABASE_BUCKET` en Vercel con ese nombre.)

3. **Settings → Environment Variables** en Vercel, agrega:
   - `SUPABASE_URL` = la URL de tu proyecto (Supabase → Settings → API → Project URL).
   - `SUPABASE_SECRET_KEY` = la **secret key** (`sb_secret_...`) de Supabase → Settings → API Keys. Es solo-servidor y salta RLS. (En proyectos viejos equivale a la *service_role*; también se acepta `SUPABASE_SERVICE_ROLE_KEY`.) **No uses la publishable key.**
   - `ADMIN_KEY` = una clave que solo tú sepas (para entrar al panel).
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
Sin Supabase, los datos se guardan en memoria (solo para probar).
