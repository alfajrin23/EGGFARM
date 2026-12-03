// Membaca catatan transaksi menjadi draf yang tetap harus ditinjau pengguna.
function parseBatchTransactions(text) {
  const entries = [], warnings = [], sections = [];
  let section = null, entry = null;
  const flush = () => { if (entry) { entries.push(entry); entry = null; } };
  for (const raw of String(text || '').replace(/\u00a0/g, ' ').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const header = line.match(/^(pemasukan|pengeluaran)\b(.*)$/i);
    if (header) {
      flush();
      section = { type: header[1].toLowerCase() === 'pemasukan' ? 'sales' : 'cash', date: parseCaptureDate(header[2]), total: null, entries: [] };
      sections.push(section);
      if (!section.date) warnings.push(`Tanggal pada “${line}” tidak dikenali; isi tanggal pada setiap transaksi.`);
    } else if (/^total\b/i.test(line)) {
      flush();
      const total = line.match(/\d[\d.,]*/);
      if (section && total) section.total = parseMoneyInput(total[0]);
    } else if (/^[-•*]\s*/.test(line)) {
      flush();
      entry = { section, text: line.replace(/^[-•*]\s*/, '') };
    } else if (entry) {
      entry.text += ` ${line}`;
    } else {
      warnings.push(`Baris tidak dikenali: ${line}`);
    }
  }
  flush();
  const rows = [];
  for (const item of entries) {
    if (!item.section) { warnings.push(`Bagian Pemasukan/Pengeluaran belum ada untuk: ${item.text}`); continue; }
    const source = item.text;
    const calculation = source.match(/(\d[\d.,]*)\s*(kg|butir|peti)?\s*[x×]\s*(?:rp\.?\s*)?(\d[\d.,]*)/i);
    const stated = source.match(/=\s*(?:rp\.?\s*)?(\d[\d.,]*)/i);
    const quantityText = source.match(/(\d[\d.,]*)\s*(kg|butir|peti)\b/i);
    const quantity = calculation ? Number(calculation[1].replace(/\./g, '').replace(',', '.')) : quantityText ? Number(quantityText[1].replace(/\./g, '').replace(',', '.')) : 0;
    const price = calculation ? parseMoneyInput(calculation[3]) : 0;
    const calculated = quantity && price ? Math.round(quantity * price) : 0;
    const amount = stated ? parseMoneyInput(stated[1]) : calculated;
    const description = source.split(/[:=]/)[0].replace(/\s*\([^)]*\)\s*$/, '').trim();
    const customer = source.match(/\(([^)]+)\)/)?.[1]?.trim() || '';
    let category = 'Telur';
    if (/jumbo/i.test(description)) category = 'Telur Jumbo';
    else if (/retak/i.test(description)) category = 'Telur retak';
    else if (/utuh/i.test(description)) category = 'Telur utuh';
    else if (/bagus/i.test(description)) category = 'Telur bagus';
    else if (/ecer/i.test(description)) category = 'Telur ecer';
    const row = { type: item.section.type, date: item.section.date || '', description, customer, category, quantity, unit: (calculation?.[2] || quantityText?.[2] || 'kg').toLowerCase(), amount, source };
    if (stated && calculated && amount !== calculated) warnings.push(`Perhitungan berbeda pada “${source}”: hasil perkalian ${rupiah(calculated)}, tertulis ${rupiah(amount)}.`);
    item.section.entries.push(row);
    rows.push(row);
  }
  for (const part of sections) {
    const sum = part.entries.reduce((total, row) => total + row.amount, 0);
    if (part.total !== null && part.total !== sum) warnings.push(`Total ${part.type === 'sales' ? 'pemasukan' : 'pengeluaran'} tertulis ${rupiah(part.total)}, sedangkan jumlah baris ${rupiah(sum)}.`);
  }
  return { rows, warnings };
}

function showBatchTransactions() {
  const farms = state.farms.filter(f => backend === 'local' || memberships.some(m => m.farm_id === f.id));
  if (!farms.length) { toast('Tidak ada lokasi yang dapat dicatat.', true); return; }
  const selected = farms.some(f => f.id === selectedFarm) ? selectedFarm : farms[0].id;
  openModal('Input penjualan dan kas dari teks', 'Tempel catatan dengan bagian Pemasukan dan Pengeluaran, lalu periksa setiap transaksi sebelum menyimpan.', `<form id="batchForm" class="form-grid">${selectField('Lokasi untuk semua transaksi', 'farm_id', farms.map(f => [f.id, f.name]), selected)}<div class="field full"><label for="batchText">Catatan transaksi</label><textarea id="batchText" rows="8" placeholder="Pengeluaran 2 Desember 2026&#10;- beli jagung 1126,6 × 8.250 = 9.294.450&#10;&#10;Pemasukan 2 Desember 2026&#10;- Jual telur 3 kg (dina) : 3kg × 22.000 = 66.000"></textarea></div><div class="field full"><button type="button" class="btn" id="batchParse">Baca catatan</button></div><div class="full" id="batchReview"></div><div class="form-actions"><button type="button" class="btn" data-close="true">Batal</button><button type="submit" class="btn btn-primary" id="batchSave" disabled>Simpan transaksi</button></div></form>`);
  const form = $('#batchForm'), review = $('#batchReview'), save = $('#batchSave');
  let rows = [];
  $('#batchText').addEventListener('input', () => { save.disabled = true; });
  $('#batchParse').addEventListener('click', () => {
    const parsed = parseBatchTransactions($('#batchText').value);
    rows = parsed.rows;
    review.innerHTML = `${parsed.warnings.map(w => `<p class="stock-error">${esc(w)}</p>`).join('')}${rows.length ? `<p class="muted-note">Periksa tanggal, kategori, jumlah, nilai, dan status. Metode pembayaran awal belum dicatat untuk penjualan dan Tunai untuk kas.</p>` : '<p class="muted-note">Tidak ada transaksi yang dikenali. Awali setiap transaksi dengan tanda -.</p>'}${rows.map((row, i) => `<section class="batch-row" data-index="${i}"><div class="batch-row-title"><b>${row.type === 'sales' ? 'Penjualan' : 'Pengeluaran'} ${i + 1}</b><button type="button" class="btn btn-sm btn-danger" data-remove-batch>Hapus</button></div><small>${esc(row.source)}</small><div class="form-grid">${formField('Tanggal', 'date', 'date', row.date, { required: true })}${row.type === 'sales' ? `${formField('Pelanggan', 'customer', 'text', row.customer)}${formField('Kategori', 'category', 'text', row.category, { required: true })}${formField('Jumlah', 'quantity', 'number', row.quantity || '', { required: true, min: 0.001, step: '0.001' })}${selectField('Satuan', 'unit', ['kg', 'butir', 'peti'], row.unit)}${selectField('Metode pembayaran', 'method', ['Belum dicatat', 'Tunai', 'Transfer bank', 'E-wallet'], 'Belum dicatat')}` : `${formField('Penerima', 'recipient', 'text', 'Tidak dicatat', { required: true })}${formField('Tujuan / keterangan', 'purpose', 'text', row.description, { required: true })}${selectField('Kategori', 'category', ['Operasional', 'Upah/tenaga kerja', 'Alat', 'Kandang/pembangunan', 'Lainnya'], 'Operasional')}${selectField('Metode', 'method', ['Tunai', 'Transfer bank', 'E-wallet'], 'Tunai')}`}${formField('Nilai (Rp)', 'amount', 'number', row.amount || '', { money: true, required: true })}${selectField('Status', 'status', ['Dibayar', 'Perlu verifikasi', 'Direncanakan'], 'Dibayar')}</div></section>`).join('')}`;
    bindMoneyInputs(review); bindDateInputs(review);
    save.disabled = !rows.length;
  });
  review.addEventListener('click', e => {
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
      if (!date || !amount || (source.type === 'sales' && (!get('category') || !Number.isFinite(quantity) || quantity <= 0 || (get('unit') === 'butir' && !Number.isInteger(quantity)))) || (source.type === 'cash' && (!get('recipient') || !get('purpose')))) {
        toast('Periksa tanggal, nilai, dan kolom wajib pada setiap transaksi.', true); return;
      }
      const common = { id: crypto.randomUUID(), farm_id: farm.id, date, amount, status: get('status') };
      if (source.type === 'sales') {
        const normalized = normalizeSaleForStock(farm.id, get('category'), quantity, get('unit'));
        drafts.push({ node, table: 'sales', row: { ...common, customer: get('customer') || null, category: get('category'), quantity, unit: get('unit'), payment_method: get('method'), note: source.source, stock_category: normalized.stock_category, normalized_quantity: normalized.normalized_quantity, normalized_unit: normalized.normalized_unit, created_at: new Date().toISOString() } });
      } else {
        drafts.push({ node, table: 'cash', row: { ...common, recipient: get('recipient'), purpose: get('purpose'), category: get('category'), method: get('method'), scope: 'Lokasi produksi', scope_name: farm.name, reference: '', note: source.source } });
      }
    }
    if (!drafts.length) return;
    let saved = 0;
    try {
      for (const draft of drafts) { await saveRecord(draft.table, draft.row); draft.node.remove(); saved++; }
      closeModal(); render(); toast(`${saved} transaksi berhasil disimpan.`);
    } catch (error) {
      save.disabled = !review.querySelector('.batch-row');
      render();
      toast(`${saved} transaksi sudah tersimpan. Transaksi yang belum tersimpan masih tersedia untuk dicoba kembali. ${error.message || ''}`, true);
    }
  });
}
