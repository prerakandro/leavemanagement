# Production deployment (Vercel + Supabase)

This application is a Next.js App Router project with Prisma and PostgreSQL. The project README targets Vercel and Supabase. No Vercel project configuration is required in the repository; connect the GitHub repository in the Vercel dashboard and use the detected Next.js defaults.

## 1. Connect the repository

1. Import this repository into Vercel and select the correct team and production branch.
2. Keep the build command as `npm run build` (or Vercel's detected Next.js build command) and the output directory at its default.
3. Deploy a preview first. Review the build output and confirm that the preview is using a non-production database before exercising write operations.

## 2. Configure production environment variables

Add these under Vercel **Project Settings → Environment Variables**, selecting **Production** (and Preview separately only if you have a separate test database):

| Variable | Production value |
| --- | --- |
| `DATABASE_URL` | Supabase pooled PostgreSQL URL, preferably transaction pooler on port `6543` with `pgbouncer=true` |
| `DIRECT_URL` | Supabase direct/session connection URL for migrations |
| `SESSION_PASSWORD` | Unique random secret, at least 32 characters |
| `RESEND_API_KEY` | Resend production API key |
| `EMAIL_FROM` | Sender address verified in Resend |
| `APP_URL` | Canonical HTTPS origin, for example `https://leave.example.com` |

Enter secrets only in Vercel's environment variable UI or its protected CLI flow. Never commit `.env` or copy production secrets into Preview. After changing a variable, create a new deployment; existing deployments keep their previous environment.

## 3. Apply database migrations safely

First confirm that the production variables point to the intended existing database and take a provider backup/snapshot. Check migration status with `npx prisma migrate status` using the production environment. Apply only reviewed, pending migrations with:

```bash
npx prisma migrate deploy
npx prisma generate
```

Use `DIRECT_URL` for migration connectivity. Do not use `prisma migrate reset`, `db push`, or `migrate dev` against production. The migrations currently in this repository include an additive `PasswordToken` table and indexes/foreign key; do not apply them until the target database's migration history has been checked. These commands do not intentionally delete application records, but database changes should still be backed up and reviewed first.

## 4. Add the custom domain, DNS, and HTTPS

1. In Vercel, open the project **Settings → Domains** and add both the apex domain (such as `example.com`) and the chosen canonical host (`www.example.com` or an app subdomain).
2. Use the exact DNS records Vercel displays for this project and domain. The usual records are an A record for an apex and a CNAME for a subdomain, but values can be project-specific. Avoid replacing nameservers or deleting existing mail TXT/MX records without first copying them.
3. Verify the domain in Vercel and wait for DNS propagation. Vercel provisions and renews TLS after domain verification; confirm the domain status is valid and HTTPS works before redirecting traffic.
4. Choose one canonical host and configure the other host to redirect to it in Vercel's domain settings. Set `APP_URL` to the canonical HTTPS origin and redeploy.

## 5. Production smoke checks

Run these against the deployment URL after the domain and environment are configured:

- Open `/login` and confirm the page and static assets load over HTTPS.
- Sign in with an existing employee account; check `/dashboard`, `/dashboard/apply`, and `/dashboard/history`.
- Submit a small, valid leave request and confirm it appears in history. Use a controlled test account and remove test data only through the application's normal reviewed workflow.
- Sign in with an existing admin account; check `/admin`, `/admin/employees`, and `/admin/leaves`.
- Confirm the request appears for the admin, then approve or reject only a test request and verify the employee sees the updated state.
- Check the Vercel function logs for database, session, and email errors. Confirm password reset/invitation email delivery only with test accounts and addresses you control.
- Confirm apex and canonical host redirects, the certificate is valid, and all requests use HTTPS.

## Current project readiness

- Framework: Next.js 16 App Router, TypeScript, Tailwind CSS.
- Data/auth: Prisma 6 with PostgreSQL, bcrypt password hashes, iron-session cookies.
- Email: Resend.
- Repository remote: GitHub is configured; no Vercel project linkage is present locally.
- The local `.env` currently uses `APP_URL=localhost`; set the production URL in Vercel rather than committing a production `.env`.
- No domain name or registrar configuration is stored in the repository. Use Vercel's live domain instructions for the domain-specific DNS values.
