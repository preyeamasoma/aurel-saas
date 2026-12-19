// Fictional demo data. All people, numbers and prices are invented.
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcrypt';
import { pool, q, one, tx } from '../src/db.js';
import { insert } from '../src/lib/core.js';
import { createInvoice, recordPayment } from '../src/modules/sales.js';
import { syncPurchase } from '../src/modules/vehicles.js';

const N = (naira) => Math.round(naira * 100);
const day = (offset) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date(Date.now() + offset * 864e5));
const at = (offset, hour = 11) => new Date(`${day(offset)}T${String(hour).padStart(2, '0')}:00:00+01:00`);

// make, model, year, asking price in naira millions, colour, mileage (km), fuel, photo from the Aurel Motors website
const CARS = [
  ['Porsche', '911 Turbo S', 2024, 375, 'Chalk', 1996, 'Petrol', 'porsche-911'], ['Ferrari', 'F8 Tributo', 2023, 585, 'Rosso Corsa', 1384, 'Petrol', 'ferrari-f8'],
  ['Lamborghini', 'Aventador SVJ Roadster', 2022, 897, 'Nero Aldebaran', 2334, 'Petrol', 'lamborghini-aventador'], ['McLaren', '720S', 2023, 477, 'Silica White', 3380, 'Petrol', 'mclaren-720s'],
  ['Mercedes-AMG', 'GT 63 S', 2024, 298, 'Selenite Grey', 5504, 'Petrol', 'amg-gt'], ['Porsche', 'Panamera Turbo S', 2023, 330, 'Jet Black', 9012, 'Petrol', 'porsche-panamera'],
  ['Audi', 'RS6 Performance', 2024, 229, 'Mythos Black', 6598, 'Petrol', 'audi-rs6'], ['BMW', 'M4 Competition', 2023, 169, 'Dravit Grey', 10944, 'Petrol', 'bmw-m4'],
  ['Land Rover', 'Range Rover Autobiography', 2024, 402, 'Santorini Black', 4748, 'Petrol', 'range-rover'], ['Mercedes-AMG', 'G 63', 2023, 337, 'Iridium Silver', 7725, 'Petrol', 'g63'],
  ['Audi', 'R8 V10 Performance', 2023, 314, 'Florett Silver', 6276, 'Petrol', 'audi-r8'], ['Ferrari', 'Roma', 2022, 434, 'Blu Corsa', 6759, 'Petrol', 'ferrari-roma'],
  ['Lamborghini', 'Huracán EVO', 2023, 494, 'Bianco', 4345, 'Petrol', 'lamborghini-huracan'], ['Mercedes-AMG', 'SL 63', 2023, 297, 'Patagonia Red', 8369, 'Petrol', 'mercedes-sl'],
  ['Bugatti', 'Chiron', 2022, 1450, 'Argent Silver', 998, 'Petrol', 'bugatti-chiron'], ['Porsche', '718 Boxster GTS 4.0', 2023, 148, 'Racing Yellow', 11748, 'Petrol', 'porsche-boxster'],
  ['Ferrari', '488 GTB', 2021, 389, 'Rosso Corsa', 14323, 'Petrol', 'ferrari-488'], ['Tesla', 'Roadster', 2025, 375, 'Pearl White', 19, 'Electric', 'tesla-model-s'],
  ['Toyota', 'Land Cruiser VXR', 2024, 210, 'White', 8200, 'Petrol'], ['Lexus', 'LX 600', 2023, 235, 'Black', 15400, 'Petrol'], ['Lexus', 'RX 350', 2022, 78, 'Grey', 31000, 'Petrol'],
  ['Mercedes-Benz', 'GLE 450', 2023, 148, 'Obsidian Black', 18700, 'Petrol'], ['BMW', 'X7 xDrive40i', 2023, 172, 'Mineral White', 14100, 'Petrol'], ['BMW', 'M5 Competition', 2022, 185, 'Marina Bay Blue', 22800, 'Petrol'],
  ['Mercedes-Benz', 'S 580', 2024, 268, 'Black', 5300, 'Petrol'], ['Toyota', 'Camry XSE', 2023, 46, 'Red', 27500, 'Petrol'], ['Toyota', 'Highlander', 2022, 62, 'Silver', 39800, 'Hybrid'],
  ['Honda', 'Accord Touring', 2023, 41, 'Blue', 24600, 'Hybrid'], ['Porsche', 'Cayenne S', 2023, 176, 'Carmine Red', 12900, 'Petrol'], ['Porsche', 'Taycan 4S', 2023, 164, 'Frozen Blue', 9600, 'Electric'],
  ['Audi', 'e-tron GT', 2023, 158, 'Daytona Grey', 8800, 'Electric'], ['Tesla', 'Model S Plaid', 2024, 165, 'Deep Blue', 4100, 'Electric'], ['BMW', 'i7 xDrive60', 2024, 248, 'Sapphire Black', 3900, 'Electric'],
  ['Cadillac', 'Escalade Sport', 2023, 195, 'Black', 16900, 'Petrol'], ['Bentley', 'Bentayga V8', 2022, 365, 'Glacier White', 11200, 'Petrol'], ['Rolls-Royce', 'Ghost', 2022, 690, 'Midnight Sapphire', 7400, 'Petrol'],
  ['Land Rover', 'Range Rover Sport', 2023, 188, 'Fuji White', 13800, 'Diesel'], ['Mercedes-Benz', 'EQS 580', 2023, 189, 'Graphite', 10200, 'Electric'], ['Toyota', 'Prado TXL', 2024, 98, 'Pearl', 6100, 'Diesel'],
  ['Ford', 'Mustang GT', 2022, 68, 'Grabber Blue', 21300, 'Petrol'],
  ['Maserati', 'MC20', 2023, 420, 'Bianco Audace', 3100, 'Petrol'], ['Aston Martin', 'DB12', 2024, 385, 'Magnetic Silver', 2200, 'Petrol'], ['Porsche', 'Macan GTS', 2024, 138, 'Gentian Blue', 5200, 'Petrol'],
  ['Mercedes-AMG', 'C 63 S E Performance', 2024, 255, 'Selenite Grey', 4300, 'Hybrid'], ['Audi', 'Q8 e-tron', 2023, 121, 'Chronos Grey', 11300, 'Electric'], ['Lexus', 'LC 500', 2022, 168, 'Structural Blue', 9400, 'Petrol'],
  ['Toyota', 'GR Supra', 2023, 94, 'Renaissance Red', 7800, 'Petrol'], ['Nissan', 'GT-R Nismo', 2022, 276, 'Pearl White', 12100, 'Petrol'], ['Genesis', 'G90', 2023, 132, 'Savile Silver', 8600, 'Petrol'],
  ['Volvo', 'XC90 Recharge', 2024, 118, 'Onyx Black', 6000, 'Hybrid'], ['Land Rover', 'Defender 110 V8', 2023, 205, 'Santorini Black', 9100, 'Petrol'], ['Lotus', 'Emira', 2024, 142, 'Seneca Blue', 2800, 'Petrol'],
];
const FIRST = ['Ada', 'Bola', 'Chidi', 'Damilola', 'Efe', 'Funmi', 'Gbenga', 'Halima', 'Ifeanyi', 'Jumoke', 'Kelechi', 'Lanre', 'Maryam', 'Nnamdi', 'Ola', 'Patience', 'Rotimi', 'Sade', 'Tunde', 'Uche', 'Victor', 'Wale', 'Yemi', 'Zainab', 'Amaka', 'Boma', 'Chioma', 'Dayo', 'Ebiere', 'Femi'];
const LAST = ['Demo', 'Sample', 'Example', 'Testman', 'Placeholder'];

export async function seed({ password, reset = false }) {
  if (!password || password.length < 8) throw new Error('Set DEMO_PASSWORD (8+ characters) in .env');
  if ((await q('SELECT 1 FROM dealerships LIMIT 1')).length) {
    if (!reset) throw new Error('The database already has data. Run "npm run seed -- --reset" to wipe it and start again.');
    if (process.env.NODE_ENV === 'production') throw new Error('Refusing to wipe a production database');
    const tables = (await q(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename<>'schema_migrations'`)).map((t) => t.tablename);
    await q(`TRUNCATE ${tables.join(',')} RESTART IDENTITY CASCADE`);
  }
  const hash = await bcrypt.hash(password, 12);
  await tx(async (c) => {
    const d = await insert(c, 'dealerships', { name: 'Aurel Motors', slug: 'aurel-motors', address: '14 Demo Crescent, Victoria Island, Lagos', phone: '+234 800 000 0000', email: 'hello@aurelmotors.example', plan: 'pro' });
    const users = {};
    for (const [role, name] of [['owner', 'Flint Diamond'], ['manager', 'Tobi Adeyemi'], ['sales', 'Zara Bello'], ['accountant', 'Emeka Nwosu']]) {
      users[role] = await insert(c, 'users', { dealership_id: d.id, name, role, email: `${role}@aurelmotors.example`, password_hash: hash });
    }
    const did = d.id;
    const owner = users.owner;

    const cars = [];
    for (const [i, [make, model, year, millions, colour, mileage, fuel, photo]] of CARS.entries()) {
      // everything bought a year ago or earlier, so older sales have a believable purchase date
      const price = N(millions * 1e6);
      const v = await insert(c, 'vehicles', {
        dealership_id: did, make, model, year, vin: `DEMOAUREL${String(i + 1).padStart(7, '0')}`, colour, mileage, fuel,
        condition: mileage < 100 ? 'New' : year >= 2023 ? 'Certified' : 'Used', asking_price: price, purchase_cost: Math.round(price * (0.78 + (i % 5) * 0.015)),
        acquired_on: day(-(400 + ((i * 17) % 120)) + (i > 25 ? 330 : 0)), status: i === 33 || i === 39 ? 'in_repair' : 'available',
        created_at: new Date(Date.now() - i * 60000),
        description: `${year} ${make} ${model} in ${colour}. Inspected and ready for viewing at Aurel Motors.`, notes: 'Demo record.',
      });
      await syncPurchase(c, v, owner.id);
      if (photo) {
        const data = await fs.readFile(new URL(`./photos/${photo}.webp`, import.meta.url));
        const f = await insert(c, 'files', { dealership_id: did, mime: 'image/webp', name: `${photo}.webp`, data });
        await insert(c, 'vehicle_photos', { dealership_id: did, vehicle_id: v.id, file_id: f.id });
      }
      cars.push(v);
    }
    for (const [i, idx] of [0, 6, 9, 18, 21, 24, 33].entries()) {
      await insert(c, 'expenses', { dealership_id: did, category: ['Repairs', 'Shipping', 'Clearing'][i % 3], amount: N(850000 + i * 240000), spent_on: day(-150 + i * 18), vendor: 'Demo Workshop Ltd', vehicle_id: cars[idx].id, created_by: owner.id });
    }
    for (let month = 0; month < 12; month++) {
      for (const [category, amount, vendor] of [['Rent', 4500000, 'Demo Properties'], ['Salaries', 6800000, 'Payroll'], ['Marketing', 900000 + month * 120000, 'Sample Media'], ['Utilities', 650000, 'Example Power Co']]) {
        await insert(c, 'expenses', { dealership_id: did, category, amount: N(amount * (0.92 + ((month * 7) % 5) * 0.04)), spent_on: day(-(month * 30 + 3)), vendor, created_by: users.accountant.id });
      }
    }

    const customers = [];
    for (let i = 0; i < 30; i++) {
      const name = `${FIRST[i]} ${LAST[i % LAST.length]}`;
      customers.push(await insert(c, 'customers', { dealership_id: did, name, email: `${FIRST[i].toLowerCase()}@customer.example`, phone: `+234 800 100 ${String(i).padStart(4, '0')}`, address: 'Lagos (demo address)' }));
    }

    const stages = ['new', 'contacted', 'test_drive', 'negotiating', 'won', 'lost'];
    const sources = ['Walk-in', 'Website', 'Phone', 'Referral', 'Social media'];
    for (let i = 0; i < 24; i++) {
      await insert(c, 'leads', { dealership_id: did, customer_id: customers[i].id, vehicle_id: cars[18 + (i % 15)].id, salesperson_id: i % 4 === 3 ? users.manager.id : users.sales.id,
        stage: stages[i % 6], source: sources[i % 5], follow_up_on: i % 6 < 4 ? day((i % 9) - 3) : null, created_at: at(-(i * 14)), notes: 'Demo lead.' });
    }
    await insert(c, 'enquiries', { dealership_id: did, customer_id: customers[0].id, vehicle_id: cars[18].id, message: 'Is this still available?' });

    for (const [offset, hour, status] of [[1, 10, 'booked'], [1, 13, 'booked'], [2, 11, 'booked'], [5, 15, 'booked'], [-4, 10, 'completed'], [-9, 14, 'completed'], [-12, 9, 'cancelled']]) {
      const i = Math.abs(offset) % 10;
      const starts_at = at(offset, hour);
      await insert(c, 'test_drives', { dealership_id: did, customer_id: customers[i].id, vehicle_id: cars[20 + i].id, salesperson_id: users.sales.id, starts_at, ends_at: new Date(+starts_at + 3600e3), status });
    }

    // completed sales over six months, with different payment states
    const sold = [[4, -352, 1], [6, -330, 1], [9, -305, 1], [11, -281, 1], [14, -262, 1], [16, -240, 1], [17, -221, 1], [21, -205, 1], [23, -188, 1], [26, -176, 1], [28, -171, 1], [29, -168, 1], [31, -166, 1],
      [1, -165, 1], [5, -140, 1], [7, -118, 1], [10, -96, 1], [15, -74, 1], [20, -55, 1], [25, -40, 1], [27, -26, 0.6], [30, -15, 0.5], [3, -6, 1], [13, -2, 0.3]];
    for (const [n, [idx, offset, share]] of sold.entries()) {
      const v = cars[idx];
      const price = v.asking_price;
      const discount = N(n % 3 === 0 ? 2500000 : 0);
      const deal = await insert(c, 'deals', { dealership_id: did, customer_id: customers[n].id, vehicle_id: v.id, salesperson_id: n % 3 === 0 ? users.manager.id : users.sales.id, price, discount, status: 'completed', completed_at: at(offset), created_at: at(offset - 3) });
      await q(`UPDATE vehicles SET status='sold', sold_at=$2, acquired_on=LEAST(acquired_on,$3::date) WHERE id=$1`, [v.id, at(offset), day(offset - 30)], c);
      await q(`UPDATE expenses SET spent_on=LEAST(spent_on,$2::date) WHERE vehicle_id=$1 AND is_purchase`, [v.id, day(offset - 30)], c);
      const inv = await createInvoice(c, owner, { customer_id: deal.customer_id, deal_id: deal.id, status: 'sent', due_on: day(offset + 14),
        items: [{ description: `${v.year} ${v.make} ${v.model}`, quantity: 1, unit_price: price }, ...(discount ? [{ description: 'Discount', quantity: 1, unit_price: -discount }] : [])] });
      await q('UPDATE invoices SET issued_on=$2 WHERE id=$1', [inv.id, day(offset)], c);
      const total = Math.round(inv.amount_due * share);
      const parts = n % 2 ? [Math.floor(total / 2), total - Math.floor(total / 2)] : [total];
      for (const [k, amount] of parts.entries()) {
        const p = await recordPayment(c, users.accountant, { invoice_id: inv.id, amount, method: ['bank_transfer', 'card', 'cash'][(n + k) % 3], reference: `DEMO-${n + 1}-${k + 1}` });
        await q('UPDATE payments SET paid_at=$2 WHERE id=$1', [p.id, at(Math.min(0, offset + k), 0)], c);
      }
    }
    for (const [n, idx] of [8, 19].entries()) {
      const v = cars[idx];
      const deal = await insert(c, 'deals', { dealership_id: did, customer_id: customers[20 + n].id, vehicle_id: v.id, salesperson_id: users.sales.id, price: v.asking_price, deposit: N(20000000), status: 'reserved' });
      await q(`UPDATE vehicles SET status='reserved' WHERE id=$1`, [v.id], c);
      const inv = await createInvoice(c, owner, { customer_id: deal.customer_id, deal_id: deal.id, status: 'sent', due_on: day(7), items: [{ description: `${v.year} ${v.make} ${v.model}`, quantity: 1, unit_price: v.asking_price }] });
      if (n === 0) await recordPayment(c, users.accountant, { invoice_id: inv.id, amount: N(20000000), method: 'bank_transfer', reference: 'DEMO-DEPOSIT' });
    }
    for (const [n, [idx, status]] of [[0, 'draft'], [12, 'draft'], [22, 'cancelled']].entries()) {
      await insert(c, 'deals', { dealership_id: did, customer_id: customers[24 + n].id, vehicle_id: cars[idx].id, salesperson_id: users.sales.id, price: cars[idx].asking_price, status });
    }

    // a second dealership, to show that data is kept apart
    const other = await insert(c, 'dealerships', { name: 'Harbor Lane Autos', slug: 'harbor-lane-autos' });
    await insert(c, 'users', { dealership_id: other.id, name: 'Kemi Demo', role: 'owner', email: 'owner@harborlane.example', password_hash: hash });
    await insert(c, 'customers', { dealership_id: other.id, name: 'Private Customer', phone: '+234 800 999 0000' });
    for (const [i, model] of ['Corolla', 'Hilux', 'RAV4'].entries()) {
      const v = await insert(c, 'vehicles', { dealership_id: other.id, make: 'Toyota', model, year: 2021, vin: `DEMOHARBOR000000${i}`, asking_price: N(28000000), purchase_cost: N(23000000) });
      await syncPurchase(c, v, null);
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await seed({ password: process.env.DEMO_PASSWORD, reset: process.argv.includes('--reset') });
    console.log('Demo data created. Sign in as owner@, manager@, sales@ or accountant@aurelmotors.example with DEMO_PASSWORD.');
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  await pool.end();
}
