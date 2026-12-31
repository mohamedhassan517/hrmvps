# Real Estate Accounting System

Projects and units, customers, sales contracts, receipts and installments, inventory, accounting,
HR and salaries, project profit reports and users. Arabic interface.
React + Express, with SQLite (default) or MySQL/MariaDB.

## Run

```bash
cp .env.example .env
docker compose up -d --build
docker compose logs app   # first run shows the "root" password
```

The app port is bound to 127.0.0.1 and is meant to be reached through the HTTPS proxy.
To open it directly on the network, set `APP_BIND=0.0.0.0` in `.env`.

For local development: `npm install`, then `npm run dev` and open http://localhost:8080.

## Upgrading an existing installation

1. **Back up first** (the SQLite volume or a MySQL dump).
2. Deploy the new code. The database is upgraded automatically at startup.
   SQLite also gets a copy named `app.db.backup-<time>`.
3. Everyone signs in again. If `root` still uses the old default password, it must be changed.
4. If startup says *"MySQL is empty but ... app.db holds records"*, the old version had been
   saving to SQLite. Remove `MYSQL_HOST` from `.env` and start again.
5. Sales from before are linked to customers by buyer name. Two different buyers with the same
   name become one customer; check the customers page.
6. Review old records: duplicate installment payments or units sold twice made by the old
   version are not removed automatically.

## Accounting rules

- Only approved entries count in totals and reports.
- Buying stock is not an expense; issuing it to a project is, at average cost.
- Deleting an entry also reverses its stock movement, project cost or installment payment.
- A sale is removed from the project page, together with its installments and entries.

## Sales

- Add a project's units from its page (all floors at once, or one by one). A unit is available,
  reserved for a customer, or sold.
- Contracts and receipts print from the project and customer pages. Set the company name and
  contract terms under Settings. **The contract text is a starting template; have a lawyer review it.**
- The collection page lists late and upcoming installments with follow-up notes.

## Salaries

- A month is 30 days. Absences, half days and unpaid leave are deducted; days with no attendance
  record count as present. Leave is counted in calendar days.
- An advance is deducted when the salary is paid. The salary expense includes it at that point.
- Press "prepare / update" after changing attendance, leave or advances, then pay each salary.

## Roles

| Action | Manager | Accountant | Employee |
|---|---|---|---|
| Users | yes | no | no |
| Sales, customers, HR, costs, reports, approvals | yes | yes | no |
| Company settings, delete employees | yes | no | no |
| Stock receipt and issue, add entries | yes | yes | yes (entries need approval) |
| Delete projects and approved entries | yes | no | no |

## Checks

```bash
npm run typecheck && npm test && npm run build
```
