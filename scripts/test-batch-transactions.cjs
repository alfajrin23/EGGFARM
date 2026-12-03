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
console.log('Pembacaan transaksi dan validasi total berhasil.');
