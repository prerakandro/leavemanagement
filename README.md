# Leave Management System

A Next.js App Router + TypeScript + Tailwind + Prisma + Supabase PostgreSQL leave management application with custom bcryptjs/iron-session authentication.

## Features

- Role-aware admin and employee layouts
- Employee account invitation, activation and password reset flows
- Leave request creation, overlap protection, approval and rejection workflows
- Admin dashboards, employee management, filtering and pagination
- Resend email notifications with escaped branded templates
- Profile and server-verified password changes

## Local setup

```bash
npm install
cp .env.example .env
npx prisma generate
npx prisma migrate dev
npm run dev
```

## Environment variables

- `DATABASE_URL`: Supabase transaction pooler URL, port `6543`, recommended with `?pgbouncer=true`.
- `DIRECT_URL`: Supabase session pooler URL, port `5432`, used by Prisma migrations.
- `SESSION_PASSWORD`: Random secret of at least 32 characters.
- `RESEND_API_KEY`: Resend API key beginning with `re_`.
- `EMAIL_FROM`: Verified sender, for example `Leave Management <no-reply@yourdomain.com>`.
- `APP_URL`: Public HTTPS origin, such as `https://your-app.vercel.app`.

Never commit `.env` or real connection strings. Configure all variables in Vercel Project Settings > Environment Variables. Verify a Resend domain and sender before production.

## Database migrations

Development:

```bash
npx prisma migrate dev --name <descriptive_name>
npx prisma generate
```

Production (after setting both pooler URLs):

```bash
npx prisma migrate deploy
npx prisma generate
```

Do not run migrations with the transaction pooler. Use `DIRECT_URL` for migration operations and keep `DATABASE_URL` for application queries.

## First admin

Create the initial database user safely through a reviewed SQL/seed process or a direct Prisma script that hashes the password with bcrypt cost 10. Do not expose a public bootstrap endpoint. Alternatively, bootstrap the first account with an internal migration/seed that uses environment-only credentials, then remove the temporary bootstrap credentials.

Example Prisma password creation must use bcryptjs and should never log the password or hash.

## Email testing

For safe testing, use a Resend test sender/API key or a verified test domain and send only to addresses you control. Create an employee with the Employees page, follow its one-time invitation link, then test forgot-password. Test approval/rejection on separate requests; repeated decisions must not send duplicate decisions.

Missing or invalid `RESEND_API_KEY` does not block account or leave actions; the UI displays an email warning and the server logs no secrets or raw tokens.

## Validation

```bash
npm run lint
npm test
npm run build
```

## Vercel deployment checklist

1. Push the latest code and link the Vercel project.
2. Add `DATABASE_URL`, `DIRECT_URL`, `SESSION_PASSWORD`, `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_URL` to the Production environment.
3. Verify the Resend sender domain and configure DNS records in Resend.
4. Run `npx prisma migrate deploy` using `DIRECT_URL`, before/around deployment.
5. Confirm the first admin account and password outside the browser.
6. Redeploy and test login, employee invitation, password reset, leave apply, approve/reject, and mobile navigation.
7. Confirm `/dashboard/profile` and account changes work, and monitor Vercel logs for application errors (no secrets or tokens are logged).

## Known limitations

- Password reset and invitation delivery depends on Resend configuration and verified sender domains.
- In-app notifications are not included; email delivery is provider-dependent.
- Leave balances and external calendar integrations are not implemented in this milestone.
