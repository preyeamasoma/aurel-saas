CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE dealerships (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'NGN',
  tax_bp INT NOT NULL DEFAULT 750 CHECK (tax_bp BETWEEN 0 AND 5000),
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  logo_file_id INT,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','sales','accountant')),
  active BOOLEAN NOT NULL DEFAULT true,
  token_version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, id)
);

-- invite and password reset links; only a hash of the token is stored
CREATE TABLE tokens (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  kind TEXT NOT NULL CHECK (kind IN ('invite','reset')),
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  role TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- uploads live in the database so they survive server restarts and redeploys
CREATE TABLE files (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  mime TEXT NOT NULL,
  name TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, id)
);
ALTER TABLE dealerships ADD FOREIGN KEY (id, logo_file_id) REFERENCES files (dealership_id, id);

CREATE TABLE vehicles (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year INT NOT NULL CHECK (year BETWEEN 1900 AND 2100),
  vin TEXT NOT NULL,
  colour TEXT NOT NULL DEFAULT '',
  mileage INT NOT NULL DEFAULT 0 CHECK (mileage >= 0),
  fuel TEXT NOT NULL DEFAULT 'Petrol',
  transmission TEXT NOT NULL DEFAULT 'Automatic',
  condition TEXT NOT NULL DEFAULT 'Used',
  purchase_cost BIGINT NOT NULL DEFAULT 0 CHECK (purchase_cost >= 0),
  asking_price BIGINT NOT NULL DEFAULT 0 CHECK (asking_price >= 0),
  notes TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','reserved','sold','in_repair')),
  acquired_on DATE NOT NULL DEFAULT CURRENT_DATE,
  sold_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, vin),
  UNIQUE (dealership_id, id)
);

CREATE TABLE vehicle_photos (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL,
  vehicle_id INT NOT NULL,
  file_id INT NOT NULL,
  FOREIGN KEY (dealership_id, vehicle_id) REFERENCES vehicles (dealership_id, id),
  FOREIGN KEY (dealership_id, file_id) REFERENCES files (dealership_id, id)
);

CREATE TABLE expenses (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  category TEXT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  spent_on DATE NOT NULL,
  vendor TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  vehicle_id INT,
  receipt_file_id INT,
  is_purchase BOOLEAN NOT NULL DEFAULT false,
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (dealership_id, vehicle_id) REFERENCES vehicles (dealership_id, id),
  FOREIGN KEY (dealership_id, receipt_file_id) REFERENCES files (dealership_id, id)
);
CREATE UNIQUE INDEX one_purchase_per_vehicle ON expenses (vehicle_id) WHERE is_purchase;

CREATE TABLE customers (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, id)
);

CREATE TABLE leads (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  customer_id INT NOT NULL,
  vehicle_id INT,
  salesperson_id INT,
  stage TEXT NOT NULL DEFAULT 'new' CHECK (stage IN ('new','contacted','test_drive','negotiating','won','lost')),
  source TEXT NOT NULL DEFAULT 'Walk-in',
  follow_up_on DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (dealership_id, customer_id) REFERENCES customers (dealership_id, id),
  FOREIGN KEY (dealership_id, vehicle_id) REFERENCES vehicles (dealership_id, id),
  FOREIGN KEY (dealership_id, salesperson_id) REFERENCES users (dealership_id, id)
);

CREATE TABLE enquiries (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  customer_id INT NOT NULL,
  vehicle_id INT,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (dealership_id, customer_id) REFERENCES customers (dealership_id, id),
  FOREIGN KEY (dealership_id, vehicle_id) REFERENCES vehicles (dealership_id, id)
);

CREATE TABLE test_drives (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  customer_id INT NOT NULL,
  vehicle_id INT NOT NULL,
  salesperson_id INT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','completed','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (dealership_id, customer_id) REFERENCES customers (dealership_id, id),
  FOREIGN KEY (dealership_id, vehicle_id) REFERENCES vehicles (dealership_id, id),
  FOREIGN KEY (dealership_id, salesperson_id) REFERENCES users (dealership_id, id),
  CONSTRAINT vehicle_clash EXCLUDE USING gist (vehicle_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'booked'),
  CONSTRAINT salesperson_clash EXCLUDE USING gist (salesperson_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'booked')
);

CREATE TABLE deals (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  customer_id INT NOT NULL,
  vehicle_id INT NOT NULL,
  salesperson_id INT NOT NULL,
  price BIGINT NOT NULL CHECK (price > 0),
  discount BIGINT NOT NULL DEFAULT 0 CHECK (discount >= 0),
  deposit BIGINT NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  trade_in_value BIGINT NOT NULL DEFAULT 0 CHECK (trade_in_value >= 0),
  trade_in JSONB,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reserved','completed','cancelled')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, id),
  FOREIGN KEY (dealership_id, customer_id) REFERENCES customers (dealership_id, id),
  FOREIGN KEY (dealership_id, vehicle_id) REFERENCES vehicles (dealership_id, id),
  FOREIGN KEY (dealership_id, salesperson_id) REFERENCES users (dealership_id, id),
  CHECK (discount <= price)
);
CREATE UNIQUE INDEX one_active_deal_per_vehicle ON deals (vehicle_id) WHERE status IN ('reserved','completed');

CREATE TABLE invoice_counters (dealership_id INT PRIMARY KEY REFERENCES dealerships, last_number INT NOT NULL);

CREATE TABLE invoices (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  number TEXT NOT NULL,
  customer_id INT NOT NULL,
  deal_id INT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','void')),
  issued_on DATE NOT NULL DEFAULT CURRENT_DATE,
  due_on DATE NOT NULL,
  tax_bp INT NOT NULL,
  subtotal BIGINT NOT NULL,
  tax BIGINT NOT NULL,
  trade_in_credit BIGINT NOT NULL DEFAULT 0,
  amount_due BIGINT NOT NULL CHECK (amount_due >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (dealership_id, number),
  UNIQUE (dealership_id, id),
  FOREIGN KEY (dealership_id, customer_id) REFERENCES customers (dealership_id, id),
  FOREIGN KEY (dealership_id, deal_id) REFERENCES deals (dealership_id, id)
);

CREATE TABLE invoice_items (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL,
  invoice_id INT NOT NULL,
  description TEXT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_price BIGINT NOT NULL,
  FOREIGN KEY (dealership_id, invoice_id) REFERENCES invoices (dealership_id, id)
);

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  invoice_id INT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount > 0),
  tax_part BIGINT NOT NULL DEFAULT 0,
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer','card','paystack')),
  reference TEXT NOT NULL DEFAULT '',
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reversed_at TIMESTAMPTZ,
  reversal_reason TEXT,
  created_by INT,
  UNIQUE (dealership_id, id),
  FOREIGN KEY (dealership_id, invoice_id) REFERENCES invoices (dealership_id, id)
);

CREATE TABLE paystack_events (
  reference TEXT PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  invoice_id INT,
  purpose TEXT NOT NULL CHECK (purpose IN ('invoice','subscription')),
  amount BIGINT NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','needs_refund')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  dealership_id INT PRIMARY KEY REFERENCES dealerships,
  email TEXT NOT NULL,
  customer_code TEXT,
  subscription_code TEXT,
  email_token TEXT,
  renews_until TIMESTAMPTZ NOT NULL
);

CREATE TABLE notification_reads (user_id INT NOT NULL REFERENCES users, key TEXT NOT NULL, PRIMARY KEY (user_id, key));

CREATE TABLE audit_log (
  id SERIAL PRIMARY KEY,
  dealership_id INT NOT NULL REFERENCES dealerships,
  user_id INT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INT,
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ON vehicles (dealership_id, status);
CREATE INDEX ON payments (dealership_id, paid_at);
CREATE INDEX ON expenses (dealership_id, spent_on);

-- paid and balance are always calculated, never stored
CREATE VIEW invoice_view AS
SELECT i.*, c.name AS customer_name, p.paid::bigint AS paid, (i.amount_due - p.paid)::bigint AS balance,
  CASE WHEN i.status = 'void' THEN 'void'
       WHEN i.status = 'draft' AND p.paid = 0 THEN 'draft'
       WHEN p.paid >= i.amount_due THEN 'paid'
       WHEN i.due_on < (now() AT TIME ZONE 'Africa/Lagos')::date THEN 'overdue'
       WHEN p.paid > 0 THEN 'part_paid'
       ELSE 'sent' END AS state
FROM invoices i
JOIN customers c ON c.id = i.customer_id
CROSS JOIN LATERAL (SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE invoice_id = i.id AND reversed_at IS NULL) p;
