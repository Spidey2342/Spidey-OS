# Notifications: architecture and setup

Spidey OS has three notification layers. Each reminder is delivered by exactly one
mechanism per device, so nothing is duplicated.

| Layer | Where | Delivers | How |
|---|---|---|---|
| Notification centre | Inside the app, everywhere | Reminders, conflicts, overdue tasks | Rebuilt from your data (`src/services/notifications.ts`) |
| Local notifications | Android app | Event, scheduled-work and deadline reminders | Scheduled on the phone by Capacitor Local Notifications |
| Remote push | Browsers (reminders), Android and browsers (server messages) | Web Push for browser reminders; FCM and Web Push for server-generated messages | Supabase Edge Functions |

## How it fits together

- **One planner** (`src/notifications/planner.ts`) turns events and tasks into
  reminders. Each reminder's key is built from everything it shows (time, lead,
  title, timezone), so an edit produces a new key.
  - Drafts, completed and cancelled tasks produce no reminders.
  - Quiet hours move a reminder to one minute before quiet hours begin, or drop it
    if that moment has passed.
- **Android** compares the plan with what's pending on the phone
  (`src/notifications/android.ts`): stale reminders are cancelled, missing ones
  scheduled, unchanged ones left alone. Syncs run one at a time.
- **Browsers** can't schedule notifications for later without timers, so their
  reminders come from `supabase/functions/dispatch-reminders`, which runs the same
  planner on the server every 5 minutes.
- **No duplicates across devices types:** the server never sends reminder pushes to
  Android (`src/notifications/routing.ts`), because the phone schedules its own.
- **No duplicates from the server:** every send is recorded in
  `notification_deliveries` first. The unique (device, key) pair means a retry or
  overlapping run skips anything already sent.
- **Permissions** are only requested from Profile → Reminders → Turn on
  notifications, after the benefit is explained. Never on page load.

## What you need to set up

Nothing below is configured yet. Until it is, the app keeps working, and the
Reminders panel says what's missing.

### 1. Database

Run `supabase/migrations/003_notifications.sql` in the Supabase SQL Editor. It
creates `devices`, `notification_preferences` and `notification_deliveries` with
row-level security, plus the `register_device` function.

### 2. Web Push (browser notifications)

1. Generate a VAPID key pair on your computer:
   `npx web-push generate-vapid-keys`
2. Put the **public** key in `.env.local` and in Vercel's environment variables:
   `VITE_VAPID_PUBLIC_KEY=...`
3. Put both keys in Supabase Edge Function secrets. The private key must never go in
   the app or in git:
   ```
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
   supabase secrets set DISPATCH_SECRET=<a long random string>
   ```
4. Deploy the functions: `npm run functions:deploy` (needs `supabase login` and
   `supabase link` first).
5. Run the dispatcher every 5 minutes. In the SQL Editor, enable the `pg_cron` and
   `pg_net` extensions, store the secret in Vault, then schedule it:
   ```sql
   select vault.create_secret('<the same DISPATCH_SECRET>', 'dispatch_secret');
   select cron.schedule('dispatch-reminders', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<project-ref>.supabase.co/functions/v1/dispatch-reminders',
       headers := jsonb_build_object(
         'x-dispatch-secret',
         (select decrypted_secret from vault.decrypted_secrets where name = 'dispatch_secret')
       )
     );
   $$);
   ```

Browser push needs HTTPS (or localhost) and the user signed in, because reminders
are computed from the account's data on the server.

### 3. Android app

1. Build the web app and create the Android project (needs Android Studio):
   ```
   npm run build
   npx cap add android
   npx cap sync android
   ```
2. Check `appId` in `capacitor.config.ts` (`com.spideyos.app`) before step 3. It
   can't change after publishing.
3. Local reminders work at this point, with no Firebase needed. On Android 13+ the
   app asks for notification permission from Profile → Reminders.

### 4. Android remote push (Firebase Cloud Messaging)

Only needed for server-generated messages (`notify-user`). Reminders don't use it.

1. Create a Firebase project and add an Android app with exactly the `appId` above.
2. Download `google-services.json` into `android/app/`.
3. Set `VITE_FCM_ENABLED=true` in `.env.local`, then rebuild and `npx cap sync android`.
   Don't enable it without the file: registering for push without it crashes the app.
4. In Firebase → Project settings → Service accounts, generate a private key and
   store the whole JSON as a secret. Never commit it:
   `supabase secrets set FCM_SERVICE_ACCOUNT="$(cat service-account.json)"`

## Not yet verified

- Neither Edge Function has been type-checked or run. Deno wasn't available while they
  were written, and nothing has been deployed.
- No notification has been tested on a real Android phone or in a real browser push
  flow. Background delivery, delivery with the app closed, exact-alarm timing and
  tap-to-open all need checking on a device.
- A failed send is recorded as failed and not retried, to avoid double delivery.

## Testing checklist on a real device

- Turn on notifications; create an event 20 minutes ahead with a 15-minute reminder;
  close the app; confirm the reminder arrives and tapping it opens the event.
- Move the event; confirm only the new time notifies.
- Complete a task with a pending reminder; confirm it no longer notifies.
- Set quiet hours around a reminder; confirm it arrives the evening before.
- Sign in on the phone and a browser; confirm each reminder appears once per device.
