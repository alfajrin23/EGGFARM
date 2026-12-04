// Membaca catatan transaksi menjadi draf yang tetap harus ditinjau pengguna.
const batchNumber = String.raw`\d+(?:[.,]\d+)*`;
const batchMoney = String.raw`[-−]?\s*(?:(?:rp\.?|idr)\s*[-−]?\s*)?${batchNumber}`;
const batchGroupedMoney = String.raw`\d{1,3}(?:\.\d{3})+(?:,00)?|\d{1,3}(?:,\d{3})+(?:\.00)?`;
const batchUnits = 'kg|butir|peti';
const batchQuantity = new RegExp(String.raw`(?<![\p{L}\p{N}.,+-])(${batchNumber})\s*(${batchUnits})\b`, 'iu');
const batchCalculation = new RegExp(String.raw`(?<![\p{L}\p{N}.,+-])(${batchNumber})\s*(${batchUnits})?\s*[x×@]\s*(${batchMoney})(?=\s*(?:=|\(|$))`, 'iu');
const batchStatedAmount = new RegExp(String.raw`[:=]\s*(${batchMoney})\s*(?:\([^()]+\))?$`, 'i');
const batchTrailingAmount = new RegExp(String.raw`\s+([-−]?\s*(?:(?:rp\.?|idr)\s*[-−]?\s*${batchNumber}|${batchGroupedMoney}))\s*(?:\([^()]+\))?$`, 'i');
const batchTotalAmount = new RegExp(String.raw`^(?:sub\s*)?total\s+(${batchMoney})\s*$`, 'i');
const batchWholeRupiah = new RegExp(String.raw`^(?:${batchGroupedMoney}|\d+(?:[.,]00)?)$`);
const batchUnknownName = /^(?:belum (?:ada|dicatat)|tidak (?:ada|dicatat|diketahui))$/i;

function readBatchMoney(text) {
  const numeric = (text || '').trim().replace(/^(?:rp\.?|idr)\s*/i, '');
  if (!batchWholeRupiah.test(numeric)) return 0;
  const amount = parseMoneyInput(numeric.replace(/[.,]00$/, ''));
  return Number.isSafeInteger(amount) ? amount : 0;
}

function parseBatchSale(details, source) {
  const [product, quality] = details.match(/^(?:(?:jual|penjualan)\b\s*)?(?:tel[ou]r\b(?:\s+(jumbo|retak|utuh|bagus|ecer)\b)?\s*)?/i);
  const categories = { jumbo: 'Telur Jumbo', retak: 'Telur retak', utuh: 'Telur utuh', bagus: 'Telur bagus', ecer: 'Telur ecer' };
  const category = categories[quality?.toLowerCase()] || 'Telur';
  const name = details.match(/\b(?:pelanggan|pembeli)\b\s*[:=-]?\s*(.+)$/i)?.[1]
    || details.match(/\(([^()]+)\)/)?.[1]
    || source.match(/\(([^()]+)\)\s*$/)?.[1]
    || details.slice(product.length);
  const customer = name.replace(batchQuantity, ' ').replace(/^[\s:;,–-]+|[\s:;,–-]+$/g, '')
    .replace(/^(?:untuk|kepada|ke)\s+/i, '').replace(/\s+/g, ' ').trim();
  const hasName = /\p{L}/u.test(customer) && !batchUnknownName.test(customer) && !/^(?:pelanggan|pembeli|tunai|transfer(?: bank)?)$/i.test(customer);
  return { customer: hasName ? customer : '', category };
}

function parseBatchRow(source, section, warnings) {
  const calculation = source.match(batchCalculation);
  const stated = source.match(batchStatedAmount) || (!calculation && source.match(batchTrailingAmount));
  const quantityText = source.match(batchQuantity);
  const weight = (calculation?.[1] || quantityText?.[1] || '').replace(/\.(?=\d{3}(?:[.,]|$))/g, '').replace(',', '.');
  const quantity = Number(weight) || 0;
  const calculated = Math.round(quantity * readBatchMoney(calculation?.[3]));
  const amount = stated ? readBatchMoney(stated[1]) : Number.isSafeInteger(calculated) ? calculated : 0;
  const details = source.slice(0, calculation?.index ?? stated?.index ?? source.length)
    .replace(/\s*[:=]\s*(?:(?:rp\.?|idr)\s*)?(?:[-–—?]+)?\s*$/i, '').trim();
  const row = {
    type: section.type, date: section.date || '', source, amount, quantity,
    unit: (calculation?.[2] || quantityText?.[2] || 'kg').toLowerCase()
  };
  if (section.type === 'sales') {
    Object.assign(row, parseBatchSale(details, source));
  } else {
    const recipient = details.match(/\b(?:penerima\b\s*[:=-]?\s*|kepada\s+|(?<=\btransfer\s)ke\s+)([^;()]+?)\)?$/i);
    const name = recipient?.[1].trim() || '';
    row.recipient = /\p{L}/u.test(name) && !batchUnknownName.test(name) ? name : 'STAFF';
    row.description = (recipient ? details.slice(0, recipient.index).replace(/[\s(;,-]+$/, '') : details) || details;
  }
  if (stated && amount && calculated && amount !== calculated) {
    warnings.push(`Perhitungan berbeda pada “${source}”: hasil perkalian ${rupiah(calculated)}, tertulis ${rupiah(amount)}.`);
  }
  return row;
}

function parseBatchTransactions(text) {
  const entries = [], warnings = [], sections = [];
  let section = null, entry = null;
  const flush = () => { if (entry) { entries.push(entry); entry = null; } };
  for (const raw of String(text || '').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u200b\ufeff]/g, '').split(/\r\n?|\n/)) {
    const line = raw.trim().replace(/\\+$/, '').trimEnd().replace(/(\*{1,2}|_{1,2}|`)(\S(?:.*?\S)?)\1/g, '$2');
    const content = line.replace(/^[^\p{L}\p{N}]+/u, '');
    if (!content) continue;
    const header = content.match(/^(pemasukan|pengeluaran)\b(.*)$/i);
    if (header) {
      flush();
      const iso = header[2].match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      const date = iso ? parseDateInput(`${iso[3]}/${iso[2]}/${iso[1]}`) : parseCaptureDate(header[2]);
      section = { type: header[1].toLowerCase() === 'pemasukan' ? 'sales' : 'cash', date, total: null, entries: [] };
      sections.push(section);
      if (!section.date) warnings.push(`Tanggal pada “${line}” tidak dikenali; isi tanggal pada setiap transaksi.`);
    } else if (/^(?:sub\s*)?total\b/i.test(content)) {
      flush();
      const total = content.match(batchStatedAmount) || content.match(batchTrailingAmount) || content.match(batchTotalAmount);
      if (section && total) section.total = readBatchMoney(total[1]);
    } else if (/^(?:catatan|rekap)\b/i.test(content)) {
      flush();
    } else {
      const bullet = line.match(/^\\?(?:[-–—•*]\s*|\d+[.)]\s+)/);
      if (bullet) {
        flush();
        entry = { section, text: line.slice(bullet[0].length) };
      } else if (entry && /^(?:[:=×]|[x@]\s*\d|(?:(?:rp\.?|idr)\s*)?\d)/i.test(line)) {
        entry.text += ` ${line}`;
      } else if (section && /^\p{L}/u.test(content) && (batchStatedAmount.test(content) || batchTrailingAmount.test(content) || batchCalculation.test(content)
        || (section.type === 'sales' ? batchQuantity.test(content) || /^(?:jual|penjualan)\b/i.test(content) : /^(?:beli|pembelian|bayar|pembayaran|ongkir|transfer|upah|biaya)\b/i.test(content)))) {
        flush();
        entry = { section, text: content };
      }
    }
  }
  flush();
  const rows = [];
  for (const item of entries) {
    if (!item.section) { warnings.push(`Bagian Pemasukan/Pengeluaran belum ada untuk: ${item.text}`); continue; }
    const row = parseBatchRow(item.text, item.section, warnings);
    item.section.entries.push(row);
    rows.push(row);
  }
  for (const part of sections) {
    const sum = part.entries.reduce((total, row) => total + row.amount, 0);
    if (part.total !== null && part.total !== sum) warnings.push(`Total ${part.type === 'sales' ? 'pemasukan' : 'pengeluaran'} tertulis ${rupiah(part.total)}, sedangkan jumlah baris ${rupiah(sum)}.`);
  }
  return { rows, warnings };
}

function renderBatchRow(row, index) {
  const sales = row.type === 'sales';
  const fields = sales ? `
    ${formField('Pelanggan', 'customer', 'text', row.customer, { required: true, placeholder: 'Isi nama pelanggan' })}
    ${formField('Kategori', 'category', 'text', row.category, { required: true })}
    ${formField('Jumlah', 'quantity', 'number', row.quantity || '', { required: true, min: 0.001, step: '0.001' })}
    ${selectField('Satuan', 'unit', ['kg', 'butir', 'peti'], row.unit)}
    ${selectField('Metode pembayaran', 'method', ['Belum dicatat', 'Tunai', 'Transfer bank', 'E-wallet'], 'Belum dicatat')}` : `
    ${formField('Penerima', 'recipient', 'text', row.recipient, { required: true })}
    ${formField('Tujuan / keterangan', 'purpose', 'text', row.description, { required: true })}
    ${selectField('Kategori', 'category', ['Operasional', 'Upah/tenaga kerja', 'Alat', 'Kandang/pembangunan', 'Lainnya'], 'Operasional')}
    ${selectField('Metode', 'method', ['Tunai', 'Transfer bank', 'E-wallet'], 'Tunai')}`;
  return `<section class="batch-row" data-index="${index}">
    <div class="batch-row-title"><b>${sales ? 'Penjualan' : 'Pengeluaran'} ${index + 1}</b><button type="button" class="btn btn-sm btn-danger" data-remove-batch>Hapus</button></div>
    <small>${esc(row.source)}</small>
    <div class="form-grid">
      ${formField('Tanggal', 'date', 'date', row.date, { required: true })}
      ${fields}
      ${formField('Nilai (Rp)', 'amount', 'number', row.amount || '', { money: true, required: true, placeholder: 'Isi nominal rupiah' })}
      ${selectField('Status', 'status', ['Dibayar', 'Perlu verifikasi', 'Direncanakan'], 'Dibayar')}
    </div>
  </section>`;
}

function showBatchTransactions() {
  const farms = state.farms.filter(f => backend === 'local' || memberships.some(m => m.farm_id === f.id));
  if (!farms.length) { toast('Tidak ada lokasi yang dapat dicatat.', true); return; }
  const selected = farms.some(f => f.id === selectedFarm) ? selectedFarm : farms[0].id;
  openModal('Input penjualan dan kas dari teks', 'Tempel catatan dengan bagian Pemasukan dan Pengeluaran, lalu periksa setiap transaksi sebelum menyimpan.', `<form id="batchForm" class="form-grid">${selectField('Lokasi untuk semua transaksi', 'farm_id', farms.map(f => [f.id, f.name]), selected)}<div class="field full"><label for="batchText">Catatan transaksi</label><textarea id="batchText" rows="8" placeholder="Pengeluaran 2 Desember 2026&#10;- beli jagung 1126,6 × 8.250 = 9.294.450&#10;&#10;Pemasukan 2 Desember 2026&#10;- Jual telur 3 kg (dina) : 3kg × 22.000 = 66.000"></textarea></div><div class="field full"><button type="button" class="btn" id="batchParse">Baca catatan</button></div><div class="full" id="batchReview"></div><div class="form-actions"><button type="button" class="btn" data-close="true">Batal</button><button type="submit" class="btn btn-primary" id="batchSave" disabled>Simpan transaksi</button></div></form>`);
  const form = $('#batchForm'), review = $('#batchReview'), save = $('#batchSave');
  const text = $('#batchText'), parse = $('#batchParse');
  let rows = [];
  text.addEventListener('input', () => {
    rows = [];
    review.replaceChildren();
    save.disabled = true;
  });
  parse.addEventListener('click', () => {
    const parsed = parseBatchTransactions(text.value);
    rows = parsed.rows;
    const message = rows.length ? 'Periksa hasil pembacaan dan lengkapi kolom wajib yang kosong sebelum menyimpan.' : 'Tidak ada transaksi yang dikenali. Gunakan bagian Pemasukan atau Pengeluaran dengan tanggal dan rincian per baris.';
    review.innerHTML = `${parsed.warnings.map(w => `<p class="stock-error">${esc(w)}</p>`).join('')}<p class="muted-note">${message}</p>${rows.map(renderBatchRow).join('')}`;
    bindMoneyInputs(review); bindDateInputs(review);
    save.disabled = !rows.length;
  });
  review.addEventListener('click', e => {
    if (form.dataset.submitBusy === 'true') return;
    const button = e.target.closest('[data-remove-batch]');
    if (button) { button.closest('.batch-row').remove(); save.disabled = !review.querySelector('.batch-row'); }
  });
  addProtectedSubmitListener(form, async e => {
    e.preventDefault();
    const farm = farmById(form.elements.farm_id.value);
    if (!farm || (backend !== 'local' && !memberships.some(m => m.farm_id === farm.id))) { toast('Pilih lokasi yang dapat Anda akses.', true); return; }
    const drafts = [];
    for (const node of review.querySelectorAll('.batch-row')) {
      const source = rows[Number(node.dataset.index)], get = name => node.querySelector(`[name="${name}"]`)?.value.trim() || '';
      const date = parseDateInput(get('date')), amount = parseMoneyInput(get('amount'));
      const quantity = Number(get('quantity'));
      if (!date || !Number.isSafeInteger(amount) || amount < 1 || (source.type === 'sales' && (!get('customer') || !get('category') || !Number.isFinite(quantity) || quantity <= 0 || (get('unit') === 'butir' && !Number.isInteger(quantity)))) || (source.type === 'cash' && (!get('recipient') || !get('purpose')))) {
        toast('Periksa tanggal, nilai, dan kolom wajib pada setiap transaksi.', true); return;
      }
      const common = { id: crypto.randomUUID(), farm_id: farm.id, date, amount, status: get('status') };
      if (source.type === 'sales') {
        const normalized = normalizeSaleForStock(farm.id, get('category'), quantity, get('unit'));
        drafts.push({ node, table: 'sales', row: { ...common, customer: get('customer'), category: get('category'), quantity, unit: get('unit'), payment_method: get('method'), note: source.source, stock_category: normalized.stock_category, normalized_quantity: normalized.normalized_quantity, normalized_unit: normalized.normalized_unit, created_at: new Date().toISOString() } });
      } else {
        drafts.push({ node, table: 'cash', row: { ...common, recipient: get('recipient'), purpose: get('purpose'), category: get('category'), method: get('method'), scope: 'Lokasi produksi', scope_name: farm.name, reference: '', note: source.source } });
      }
    }
    if (!drafts.length) return;
    parse.disabled = true;
    text.readOnly = true;
    let saved = 0;
    try {
      for (const draft of drafts) { await saveRecord(draft.table, draft.row); draft.node.remove(); saved++; }
      closeModal(); render(); toast(`${saved} transaksi berhasil disimpan.`);
    } catch (error) {
      save.disabled = !review.querySelector('.batch-row');
      render();
      toast(`${saved} transaksi sudah tersimpan. Transaksi yang belum tersimpan masih tersedia untuk dicoba kembali. ${error.message || ''}`, true);
    } finally {
      parse.disabled = false;
      text.readOnly = false;
    }
  });
}
