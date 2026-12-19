# Progress against SPEC.md

[x] built and checked here (automated test or browser click-through)
[~] built, but not fully checked: see the note

## Setup, database, design
- [x] React, Vite, Express, PostgreSQL, versioned migrations, design tokens
- [x] Aurel Motors colours, fonts and emblem (website repository only read)
- [x] Sidebar on desktop, menu on phones, 360px width without sideways scroll
- [x] Light and dark mode
- [~] Loading, empty, error and success states (built on all screens; not each one triggered by hand)
- [~] Confirm before destructive actions, labelled forms, keyboard use (no screen reader or full keyboard or contrast audit)

## Accounts, roles, multi-tenant
- [x] Sign up, login, invite with single-use link, deactivate
- [~] Logout, password reset, profile, change password (built; reset link has no email delivery)
- [x] Dealership separation, including changed IDs and cross-dealership links
- [x] Roles enforced on the server; sales cannot see cost or profit

## Features
- [x] Dashboard with date range
- [x] Vehicles: fields, unique VIN, photos, status, search, filter, sort, pages, costs, profit, days in stock
- [x] Customers: history and duplicate warning
- [x] Leads pipeline with follow-up reminders
- [x] Test drives: book, reschedule, cancel, complete, no double-booking
- [x] Deals, including trade-in and one active deal per car
- [x] Invoices: numbering, items, tax, states, PDF, no hard delete
- [x] Payments: instalments, receipts, reversals, no overpayment
- [x] Expenses with vehicle link
- [x] Expense receipt upload
- [x] Analytics and seven reports with CSV and PDF
- [x] In-app notifications
- [x] Public showroom with enquiry, rate limit and spam trap
- [x] Settings and logo upload
- [x] Plan limits enforced on the server
- [~] Paystack invoice payments and Pro subscription (tested with simulated Paystack events only, never against real Paystack; renewal and cancel not tested)
- [x] Audit log

## Security
- [x] Hashed passwords and tokens, CSRF, parameterised queries, validation, CSV formula protection
- [~] Secure cookies, rate limits, security headers (production settings not run live)
- [~] Independent security review: not done

## Demo data, tests, delivery
- [x] Seed: 4 roles, 52 vehicles, 30 customers, all lead stages, deals, payments, 6 months of expenses, second dealership
- [x] Tests: login, roles, separation, money, double sale, clashes, webhooks, plan limits, exports
- [x] README, .env.example, .gitignore
- [~] Windows setup steps (written, not run on Windows)
- [~] Deployment guide (written, not deployed)

## Redesign (December 2026)
- [x] New design system: Cormorant Garamond headings, Inter numbers and text, Raleway labels; dark and light themes.
- [x] Animated dashboard: count-up KPI cards with sparklines, smooth gradient area chart (3M/6M/1Y), staggered reveals, page transitions. Motion turns off for people who prefer reduced motion.
- [x] Analytics page: monthly area chart, cars sold, sales by make, sales per salesperson, stock and lead donuts.
- [x] 12 months of demo data and 52 cars. Tests: 26 pass. Browser click-through: no errors other than the expected sign-in 401.
- [~] Not checked: screen readers, full keyboard navigation, real Paystack test payments.
