const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync('app.js', 'utf8');
const extract = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const context = { rupiah: n => `Rp${n}`, today: () => '2026-12-03' };
vm.createContext(context);
vm.runInContext(extract('function parseDateInput(', 'function bindDateInputs(') + extract('function parseMoneyInput(', 'function bindMoneyInputs(') + extract('function parseCaptureDate(', 'function captureNumber(') + fs.readFileSync('batch-transactions.js', 'utf8'), context);
const sample = `Pengeluaran 2 Desember 2026
- beli jagung 1126,6 × 8.250 =
9.294.450

Pemasukan 2 Desember 2026
- Jual telur jumbo 3 kg (dina) : 3kg × 22.000 = 66.000
- Jual telur utuh 3kg (dina) : 3kg × 25.000 = 75.000
- Jual telur retak 1kg (akam) : 1 kgx20.000 = 20.000
- jual telur 88kg (aanghengky) : 88kg x 24.000 = 2.112.000
- Jual telur 115 kg (sppg cilaku) : 115 x 24500 = 2.817.500
- Jual telur 5kg (sppg cilaku/ana) : 5 x 24.500 = 122.500
- Jual telur 10kg (akam) : 10kg x 24.000 = 240.000
total : 5.453.000`;
const result = context.parseBatchTransactions(sample);
assert.equal(result.rows.length, 8);
assert.equal(result.warnings.length, 0);
assert.equal(result.rows[0].amount, 9294450);
assert.equal(result.rows[0].quantity, 1126.6);
assert.equal(result.rows[1].customer, 'dina');
assert.equal(result.rows[2].category, 'Telur utuh');
assert.equal(result.rows[3].category, 'Telur retak');
assert.equal(result.rows[5].quantity, 115);
assert.equal(result.rows.every(row => row.date === '2026-12-02'), true);
assert.equal(result.rows.slice(1).reduce((sum, row) => sum + row.amount, 0), 5453000);
const mismatch = context.parseBatchTransactions('Pemasukan 31 Februari 2026\n- telur 2 kg : 2 x 10.000 = 30.000\ntotal: 40.000');
assert.equal(mismatch.rows[0].date, '');
assert.equal(mismatch.warnings.length, 3);
assert.equal(context.parseBatchTransactions('- telur 2 kg x 10.000').rows.length, 0);

const december3 = `💸Pengeluaran 3 Desember 2026
- beli bensin : 200.000
- beli air : 50.000
- Pembayaran tepung batu (grit) : 1.940.000
- Ongkir + ongkos bongkar : 275.000
Total pengeluaran hari ini : Rp. 525.000

💵Pemasukan 3 Desember 2026
- jual telur toko sugema 90kg : 90kg x 25.500 = 2.295.000
- jual telur 30kg (taufik) : 750.000
- jual telur 125kg (Sppg cilaku) : 3.125.000
Total pemasukan hari ini : 6.170.000`;

const escaped = december3.split('\n').map(line => line.replace(/^-/, '\\-') + '\\').join('\r\n');
const formatted = december3.replace(/^(💸|💵)(.*)$/gm, '$1 *$2*').replace(/^- /gm, '');
for (const text of [december3, escaped, `Laporan harian\n${formatted}\nTerima kasih`]) {
  const { rows, warnings } = context.parseBatchTransactions(text);
  assert.equal(rows.length, 7);
  assert.equal(rows.every(row => row.date === '2026-12-03'), true);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Total pengeluaran.*525000.*2465000/);
  assert.equal(Array.from(rows.slice(0, 4), row => `${row.recipient}|${row.description}|${row.amount}`).join('\n'), [
    'STAFF|beli bensin|200000', 'STAFF|beli air|50000', 'STAFF|Pembayaran tepung batu (grit)|1940000', 'STAFF|Ongkir + ongkos bongkar|275000'
  ].join('\n'));
  assert.equal(Array.from(rows.slice(4), row => `${row.customer}|${row.quantity}|${row.amount}`).join('\n'), [
    'toko sugema|90|2295000', 'taufik|30|750000', 'Sppg cilaku|125|3125000'
  ].join('\n'));
}

const incomplete = context.parseBatchTransactions(`**Pengeluaran 2026-12-03**
1. Bayar upah kepada Pak Budi : Rp250.000,00
beli pakan
- biaya 2 peti
💵 Pemasukan 03/12/2026
- jual telur 90kg : 2.295.000
jual telur 2,5 kg pelanggan: Lina :
- jual telur 3 kg ke Ibu Dewi : 3 kg × 25.000
- jual telur 1kg (Ani) : Rp
- jual telur 1kg (Dina) : 25.5`);
assert.equal(incomplete.rows.length, 8);
assert.equal(incomplete.warnings.length, 0);
assert.equal(incomplete.rows.every(row => row.date === '2026-12-03'), true);
assert.equal(incomplete.rows[0].recipient, 'Pak Budi');
assert.equal(incomplete.rows[0].description, 'Bayar upah');
assert.equal(incomplete.rows[0].amount, 250000);
assert.equal(incomplete.rows[1].recipient, 'STAFF');
assert.equal(incomplete.rows[1].amount, 0);
assert.equal(incomplete.rows[2].amount, 0);
assert.equal(incomplete.rows[3].customer, '');
assert.equal(incomplete.rows[3].amount, 2295000);
assert.equal(incomplete.rows[4].customer, 'Lina');
assert.equal(incomplete.rows[4].quantity, 2.5);
assert.equal(incomplete.rows[4].amount, 0);
assert.equal(incomplete.rows[5].customer, 'Ibu Dewi');
assert.equal(incomplete.rows[5].amount, 75000);
assert.equal(incomplete.rows[6].customer, 'Ani');
assert.equal(incomplete.rows[6].amount, 0);
assert.equal(incomplete.rows[7].amount, 0);
const negative = context.parseBatchTransactions('Pengeluaran 3 Desember 2026\n- bensin (penerima: belum dicatat) : - 50.000\n- ongkir Rp -10.000');
assert.equal(negative.rows[0].amount, 0);
assert.equal(negative.rows[0].recipient, 'STAFF');
assert.equal(negative.rows[1].amount, 0);
console.log('Pembacaan transaksi dan validasi total berhasil.');
