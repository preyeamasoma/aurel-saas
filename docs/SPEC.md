Build: Aurel Motors Dealership Management SaaS

You are a senior full-stack developer. Build a complete, working SaaS dashboard for car dealerships. Aurel Motors, a fictional dealership, is the demo business.

How to work
Do not write code yet. Read this whole file, then give me a plan: folder structure, database design, API routes, pages and build phases. List anything unclear. Wait for my approval.
Save this file as docs/SPEC.md and put the key rules in AGENTS.md.
Build one phase at a time. After each: run tests and the build, fix failures, tell me how to check it in the browser, then STOP until I say continue.
Keep a checklist in docs/PROGRESS.md covering every item in this spec. Never mark something done unless it works.
No placeholder buttons, fake charts or TODOs in finished phases. If you cannot do something, say so.
I am learning, so explain important decisions simply.
Stack
Client: React, Vite, React Router, Chart.js (react-chartjs-2), plain CSS with design tokens, JavaScript
Server: Node.js, Express, PostgreSQL using pg with versioned SQL migrations
zod (validation), bcrypt, JWT in httpOnly cookies, pdfkit (PDF), Vitest and Supertest (tests)
Folders: client/, server/, docs/
Design
Premium car dealership feel. If I provide the Aurel Motors website files, match its colours, fonts and logo. Treat them as read-only. Otherwise propose a palette and ask me.
Sidebar on desktop, simple navigation on phones. Every page works at 360px width.
Light and dark mode. Loading, empty, error and success states on every screen.
Confirm before destructive actions. Keyboard accessible, labelled forms, good contrast.
Multi-tenant rules
Many dealerships can use the app. Each sees only its own data.
Every business table has dealership_id. Every query filters by the logged-in user's dealership, taken from the session and never from the browser.
Linked records (customer, vehicle, deal, invoice) must belong to the same dealership.
Roles (enforce on the server)
Owner: everything, including billing, settings and team
Manager: vehicles, customers, leads, deals, invoices, payments, expenses, reports
Sales: customers, assigned leads, test drives, draft deals; view vehicles; cannot see purchase cost or profit
Accountant: invoices, payments, expenses, reports; view deals and vehicles
Features

Accounts: sign up creates a dealership and its owner; login, logout, password reset, profile, change password. Invite team members with single-use expiring links. Deactivate users. Locally, print invite and reset links to the server console.

Dashboard: revenue, expenses, profit, unpaid balances, cars in stock, cars sold, new leads, upcoming test drives, overdue invoices, recent activity. Date range filter.

Vehicles: make, model, year, VIN (unique per dealership), colour, mileage, fuel, transmission, condition, purchase cost, asking price, photos, notes. Status: available, reserved, sold, in repair. Search, filter, sort, paginate. Per-car costs (repairs, shipping, clearing) and profit per car. Days in stock.

Customers: contacts, notes, full history of enquiries, test drives, deals and payments. Search and duplicate warning.

Leads: pipeline of new, contacted, test drive, negotiating, won, lost. Source, assigned salesperson, interested vehicle, follow-up date, reminders on the dashboard.

Test drives: book, reschedule, cancel, complete. Prevent double-booking a car or salesperson.

Deals: customer, vehicle, price, discount, trade-in, deposit, salesperson. Status: draft, reserved, completed, cancelled. A car cannot be in two active deals. Reserving or completing updates the car's status; cancelling releases it.

Invoices: numbered per dealership, line items, configurable tax, due date, draft, sent, part-paid, paid, overdue, void. PDF download. Never hard-delete an issued invoice.

Payments: part payments and instalments; cash, bank transfer, card, Paystack. Running balance, receipts (PDF), reversals with a reason. No overpayment.

Paystack (test mode only): server creates the payment; webhook verifies the signature, amount and currency; repeated events are counted once. Large car payments can be recorded manually as bank transfers.

Expenses: category, amount, date, vendor, optional linked vehicle, receipt upload.

Analytics: monthly revenue and expenses, profit, sales by make, sales per salesperson, lead conversion, average days in stock.

Reports: sales, payments, outstanding balances, expenses, inventory, profit per vehicle, leads. Date filters, CSV and PDF export.

Notifications: in-app alerts for follow-ups, test drives and overdue invoices.

Public showroom: a page per dealership listing available cars with details and an enquiry form that creates a lead. Never expose cost or internal notes. Rate-limit and add spam protection.

Settings: dealership name, logo, address, phone, email, currency (default NGN), tax rate, invoice prefix.

SaaS billing (test mode): Free and Pro plans with clear limits, upgrade flow with Paystack test subscriptions, limits enforced on the server.

Audit log: who created, changed, voided or deleted important records, and when.

Correct numbers
Store money as integer kobo in BIGINT and handle large values safely in JavaScript. Calculate totals on the server.
Revenue = payments received minus reversals. Invoices alone are not revenue.
Profit per car = sale price after discount, excluding tax, minus purchase cost and car costs.
Business profit for a period = revenue minus expenses paid. Buying a car counts as an expense, recorded once. Label this as cash profit.
A trade-in reduces the cash owed and is added to inventory at its agreed value.
Use the Africa/Lagos timezone for reports.
Use database transactions for deals, payments, invoice numbering and sign up.
Security

Hashed passwords, hashed expiring tokens, secure cookies, CSRF protection, rate limiting, security headers, parameterised queries, input validation, safe file uploads (type and size limits, access checks), CSV formula protection, no secrets in Git, friendly errors without internal details.

Demo data

A seed script for Aurel Motors: 1 user per role, 25 vehicles, 30 customers, leads in every stage, test drives, deals, invoices, payments and 6 months of expenses. All names and details are fake. Add a second dealership to prove data separation. Demo passwords come from .env.

Tests

Login, role permissions, dealership separation (including changing IDs in URLs), money calculations, double-selling a car, test drive clashes, repeated webhooks, plan limits, exports.

Delivery
README with setup on Windows, environment variables and commands
.env.example, .gitignore, migration and seed scripts
Deployment guide: Vercel (client), Render (API), Neon (database), with /api forwarded to the API. Use persistent file storage for uploads, since the server's local disk may be wiped.
Phases
Setup, database, design system
Accounts, roles, team
Vehicles
Customers, leads, test drives
Deals, invoices, payments
Expenses, dashboard, analytics
Reports, exports, notifications, audit log
Public showroom, settings
Paystack and SaaS billing
Security review, tests, demo data, deployment

Start with the plan only.