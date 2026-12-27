# Hosting

The app ran on Railway, in the EU region. These notes work for any hosting with Node and PostgreSQL, with the adaptations indicated.

## What is needed

| Part | What |
| --- | --- |
| App | `pnpm build` and `pnpm start`. Before each release, `pnpm exec prisma migrate deploy`. Health check at `/api/health`. |
| PostgreSQL | Developed with version 17 and used with 18. |
| Daily job | `scripts/daily.sh`, with the `Dockerfile.jobs` image (includes `pg_dump` 18): deletes the closed companies, the demo copies and the old counters, and makes the backups. |
| 3 private S3 buckets | Files (logos), copy of the files and database copies. Without a bucket, logos stay in a local folder. |
| Resend | Sends the emails. **Without it the verification codes do not arrive and nobody can sign in**, because two-step verification is mandatory. |
| Sentry | Optional: errors only. |

The environment variables are explained in `.env.example`.

## Before opening the app to real people

- **Do not run the seed in production.** The sample data and the passwords in `.env.example` are public.
- Generate a new `BETTER_AUTH_SECRET` and keep the secrets only in the hosting dashboard.
- Create the developer account: set `DEVELOPER_EMAIL` and run `pnpm developer:create`, which shows a temporary password only once.
- **Limits per IP:** the app reads the IP from the `X-Real-IP` header, which on Railway is written by the proxy. On another host, confirm that the proxy replaces the value sent by the visitor; if it does not, the attempt limits can be bypassed (`server/auth/ip-key.ts`).
- **In the daily job, `DATABASE_URL` cannot end in `?schema=public`.** `.env.example` has that ending, which the app accepts, but `pg_dump` refuses it and the copy fails with an error. The same goes for the address used when restoring. Without that ending, both the app and the copies work.
- **Confirm that the copies exist.** Without the `S3_DATABASE_BACKUP_*` and `S3_BACKUP_*` variables, the daily job copies nothing and still ends without an error. Check that the day's file appears in the bucket, and test a restore.
- **The `/demo` page is always open:** any visitor, without signing in, creates a temporary sample company in the same database. The data is separate and there are limits, but there is no option to turn it off. If you do not want it, you have to remove it from the code.
- **Emails:** without `RESEND_API_KEY`, the emails, including the sign-in codes, are written on the server (`.outbox` and log). This is only for development.
- Deal with GDPR: privacy policy, retention periods and agreements with the services used.

## The key of the database copies

The copies are encrypted (AES-256-GCM) with `DATABASE_BACKUP_KEY`. **Losing the key means losing the copies**: keep a copy of it in a password manager.

- `pnpm backup:new-key` generates a key and shows its fingerprint.
- `pnpm backup:key-fingerprint` confirms that the key you kept is the same one the job writes in the log.
- When changing the key, keep the old one for at least 14 days, which is how long the copies last.
- Without a key, or with an invalid one, the copy fails instead of going out unencrypted.

## Restoring the database

**Restoring replaces the data.** First make a copy of the current state and stop the app. The commands are for bash; in Git Bash on Windows, run `export MSYS_NO_PATHCONV=1` first and use `$(pwd -W)` instead of `$PWD`.

1. Download the day's copy from the bucket, `base-de-dados/YYYY-MM-DD.dump.enc`.
2. Build the job image and decrypt the copy, with the key in a terminal variable:

   ```bash
   docker build -f Dockerfile.jobs -t timesheet-jobs .
   read -rs DATABASE_BACKUP_KEY && export DATABASE_BACKUP_KEY
   docker run --rm -v "$PWD:/out" -e DATABASE_BACKUP_KEY timesheet-jobs \
     pnpm -s backup:decrypt /out/YYYY-MM-DD.dump.enc /out/YYYY-MM-DD.dump
   unset DATABASE_BACKUP_KEY
   ```

3. Restore:

   ```bash
   docker run --rm -v "$PWD:/out" timesheet-jobs \
     pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error \
     --dbname="<database address, without ?schema=public>" /out/YYYY-MM-DD.dump
   ```

4. Start the app again, check `/api/health`, sign in and delete the decrypted files.

For the files, copy the missing objects back from the copy bucket, which has the same structure.
