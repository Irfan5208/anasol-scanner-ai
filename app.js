/**
 * Auto-Scan Lembar Jawaban PG — Format Excel jwbnpg
 * 100% Client-Side | DeepSeek Vision API (deepseek-flash)
 */

const TOTAL_STUDENTS = 40;
const MAX_QUESTIONS = 30;
const STORAGE_KEY_STATE = 'smk_jwbnpg_state_v1';
const STORAGE_KEY_API = 'smk_jwbnpg_deepseek_api_key';
const STORAGE_KEY_ENDPOINT = 'smk_jwbnpg_deepseek_endpoint';

const DEFAULT_DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const DEEPSEEK_MODEL = 'deepseek-flash';
const BATCH_DELAY_MS = 2200; // Jeda aman antar request API

// =========================================================================
// 1. INDEXEDDB STORAGE UNTUK FOTO (Agar localStorage tidak penuh)
// =========================================================================
const ImageStore = (() => {
  const DB_NAME = 'smk_jwbnpg_images_db';
  const STORE_NAME = 'images';
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!window.indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function put(id, dataUrl) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function getAll() {
    const db = await openDB();
    const map = new Map();
    if (!db) return map;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          map.set(cursor.key, cursor.value);
          cursor.continue();
        } else {
          resolve(map);
        }
      };
      req.onerror = () => resolve(map);
    });
  }

  async function remove(id) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function clear() {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  return { put, getAll, remove, clear };
})();

// =========================================================================
// 2. STATE APLIKASI
// =========================================================================
function createDefaultStudents() {
  return Array.from({ length: TOTAL_STUDENTS }, (_, idx) => ({
    id: idx + 1,
    name: '',
    hasImage: false,
    status: 'belum_upload', // belum_upload | siap | memproses | selesai | perlu_cek | error
    errorMsg: '',
    answers: Array(MAX_QUESTIONS).fill(''),
  }));
}

function createDefaultState() {
  return {
    config: {
      tingkatKelas: 'Kelas X',
      programKeahlian: 'Pengembangan Perangkat Lunak dan Gim (PPLG)',
      jenisAsesmen: 'ASTS Ganjil',
      mataPelajaran: '',
      kelasRombel: '',
      jumlahSoal: 25,
    },
    students: createDefaultStudents(),
  };
}

let state = loadState();
const imageCache = new Map();
let isBatchRunning = false;
let stopBatchRequested = false;
let isGridCollapsed = false;

// =========================================================================
// 3. PERSISTENSI LOCALSTORAGE
// =========================================================================
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STATE);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    const defaults = createDefaultState();

    const mergedConfig = { ...defaults.config, ...(parsed.config || {}) };
    if (![20, 25, 30].includes(Number(mergedConfig.jumlahSoal))) {
      mergedConfig.jumlahSoal = 25;
    } else {
      mergedConfig.jumlahSoal = Number(mergedConfig.jumlahSoal);
    }

    const mergedStudents = defaults.students.map((defStu, idx) => {
      const saved = parsed.students && parsed.students[idx];
      if (!saved) return defStu;
      const ans = Array(MAX_QUESTIONS).fill('');
      if (Array.isArray(saved.answers)) {
        for (let i = 0; i < MAX_QUESTIONS; i++) {
          ans[i] = sanitizeAnswerChar(saved.answers[i]);
        }
      }
      return {
        ...defStu,
        name: typeof saved.name === 'string' ? saved.name : '',
        hasImage: Boolean(saved.hasImage),
        status: saved.status === 'memproses' ? 'siap' : (saved.status || 'belum_upload'),
        errorMsg: '',
        answers: ans,
      };
    });

    return { config: mergedConfig, students: mergedStudents };
  } catch {
    return createDefaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(state));
    const el = document.getElementById('autosaveIndicator');
    if (el) {
      const now = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      el.textContent = `Tersimpan ${now}`;
    }
  } catch (err) {
    console.error('Gagal menyimpan state:', err);
  }
}

function getApiKey() {
  return (localStorage.getItem(STORAGE_KEY_API) || '').trim();
}

function setApiKey(key) {
  localStorage.setItem(STORAGE_KEY_API, key.trim());
}

function getApiEndpoint() {
  const saved = (localStorage.getItem(STORAGE_KEY_ENDPOINT) || '').trim();
  return saved || DEFAULT_DEEPSEEK_ENDPOINT;
}

function setApiEndpoint(url) {
  const cleaned = url.trim();
  if (!cleaned) {
    localStorage.removeItem(STORAGE_KEY_ENDPOINT);
  } else {
    localStorage.setItem(STORAGE_KEY_ENDPOINT, cleaned);
  }
}

// =========================================================================
// 4. UTILITAS VALIDASI, STATUS & KOMPRESI GAMBAR
// =========================================================================
function sanitizeAnswerChar(val) {
  if (val === null || val === undefined) return '';
  const ch = String(val).trim().toUpperCase().slice(0, 1);
  if (['A', 'B', 'C', 'D', 'E', '-', '?'].includes(ch)) {
    return ch;
  }
  return '';
}

function computeStudentStatus(student) {
  if (student.status === 'memproses') return 'memproses';
  if (student.status === 'error') return 'error';

  const n = state.config.jumlahSoal;
  const active = student.answers.slice(0, n);
  const hasAnyAnswer = active.some((v) => v !== '');

  if (!student.hasImage && !hasAnyAnswer) {
    return 'belum_upload';
  }
  if (student.hasImage && !hasAnyAnswer) {
    return 'siap';
  }

  const needsCheck = active.some((v) => v === '?' || v === '-' || v === '');
  return needsCheck ? 'perlu_cek' : 'selesai';
}

function refreshAllStatuses() {
  state.students.forEach((stu) => {
    if (stu.status !== 'memproses' && stu.status !== 'error') {
      stu.status = computeStudentStatus(stu);
    }
  });
}

function getStatusMeta(status) {
  switch (status) {
    case 'selesai':
      return { label: 'Selesai', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
    case 'perlu_cek':
      return { label: 'Perlu Cek', badge: 'bg-amber-100 text-amber-900 border-amber-300' };
    case 'memproses':
      return { label: 'Memproses AI...', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200 animate-pulse' };
    case 'siap':
      return { label: 'Siap Diproses', badge: 'bg-sky-100 text-sky-800 border-sky-200' };
    case 'error':
      return { label: 'Gagal API', badge: 'bg-rose-100 text-rose-800 border-rose-200' };
    default:
      return { label: 'Belum Upload', badge: 'bg-slate-100 text-slate-500 border-slate-200' };
  }
}

/**
 * Kompresi gambar di sisi browser: max lebar 1200px, JPEG quality 0.85
 */
function compressImageFile(file, maxWidth = 1200, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak valid.'));
      img.onload = () => {
        let targetW = img.width;
        let targetH = img.height;

        if (targetW > maxWidth) {
          const ratio = maxWidth / targetW;
          targetW = maxWidth;
          targetH = Math.round(img.height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;

        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// =========================================================================
// 5. INTEGRASI DEEPSEEK API (VISION)
// =========================================================================
function buildVisionPrompt(questionCount) {
  return `Kamu adalah asisten pemeriksa lembar jawaban Pilihan Ganda (PG) sekolah SMK yang sangat teliti.
Tugasmu: Baca seluruh jawaban siswa dari nomor 1 sampai nomor ${questionCount} pada gambar lembar jawaban ini.

ATURAN PEMBACAAN KETAT:
1. Lembar jawaban dapat berupa huruf tulisan tangan (A, B, C, D, E - huruf besar maupun kecil) ATAU opsi pilihan (A, B, C, D, E) yang disilang (X), dilingkari, dicentang, atau dihitamkan.
2. Jika siswa mencoret/meralat satu jawaban lalu menulis atau menyilang jawaban pengganti di sebelahnya, ABAIKAN jawaban yang dicoret dan ambil hanya jawaban final yang dimaksud siswa.
3. Jika sebuah nomor kosong / tidak dijawab sama sekali, isi dengan tanda "-".
4. Jika sebuah nomor memiliki lebih dari satu jawaban aktif (ganda tanpa ralat jelas), tulisan tidak bisa dibedakan hurufnya, atau terlalu buram/ragu, isi dengan tanda "?".
5. Jawab HANYA dalam format JSON valid tanpa teks tambahan, dengan struktur:
{"answers": ["A", "B", "C", ...]}
6. Array "answers" harus berisi TEPAT ${questionCount} elemen berurutan dari nomor 1 hingga nomor ${questionCount}.
7. Setiap elemen array HANYA boleh berisi satu karakter uppercase: "A", "B", "C", "D", "E", "-", atau "?".`;
}

async function parseDeepSeekHttpError(response) {
  let detail = `HTTP ${response.status}`;
  try {
    const errJson = await response.json();
    if (errJson?.error?.message) detail = errJson.error.message;
  } catch {
    // abaikan jika respons bukan JSON
  }

  if (response.status === 401) {
    return `API Key tidak valid atau ditolak (401): ${detail}`;
  }
  if (response.status === 402) {
    return `Saldo DeepSeek API tidak mencukupi (402). Silakan top-up di platform.deepseek.com.`;
  }
  if (response.status === 429) {
    return `Batas permintaan API tercapai (429): ${detail}`;
  }
  return detail;
}

async function callDeepSeekVision(dataUrl, questionCount, retryOn429 = true) {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('API Key DeepSeek belum diisi.');
  }

  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    throw new Error('Data gambar tidak valid.');
  }

  const endpoint = getApiEndpoint();
  const payload = {
    model: DEEPSEEK_MODEL,
    temperature: 0.1,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: buildVisionPrompt(questionCount) },
          {
            type: 'image_url',
            image_url: { url: dataUrl },
          },
        ],
      },
    ],
  };

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      'Gagal terhubung ke server API (kemungkinan terblokir CORS browser atau koneksi terputus). Jika terjadi di GitHub Pages, gunakan URL Proxy di kolom Endpoint.'
    );
  }

  // Tangani rate-limit (429) dengan 1x retry otomatis setelah 5 detik
  if (response.status === 429 && retryOn429) {
    showToast('Terkena batas permintaan API (429). Menunggu 5 detik lalu mencoba ulang...', 'warning');
    await sleep(5000);
    return callDeepSeekVision(dataUrl, questionCount, false);
  }

  if (!response.ok) {
    const errMsg = await parseDeepSeekHttpError(response);
    throw new Error(errMsg);
  }

  const data = await response.json();
  const rawText = data?.choices?.[0]?.message?.content;
  if (!rawText) {
    throw new Error('Respons AI kosong.');
  }

  const cleanedText = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleanedText);

  if (!parsed || !Array.isArray(parsed.answers)) {
    throw new Error('Format JSON dari DeepSeek tidak sesuai (tidak ada array "answers").');
  }

  const normalized = [];
  for (let i = 0; i < questionCount; i++) {
    const ch = sanitizeAnswerChar(parsed.answers[i]);
    normalized.push(ch || '-');
  }

  return normalized;
}

async function testApiConnection() {
  const apiKey = getApiKey();
  if (!apiKey) {
    updateApiStatusBadge('empty');
    showToast('Masukkan DeepSeek API Key terlebih dahulu.', 'warning');
    return;
  }

  updateApiStatusBadge('testing');
  try {
    const endpoint = getApiEndpoint();
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: DEEPSEEK_MODEL,
          max_tokens: 10,
          messages: [{ role: 'user', content: 'Balas hanya dengan kata OK.' }],
        }),
      });
    } catch {
      throw new Error(
        'Request diblokir browser (CORS) atau jaringan bermasalah. Gunakan Cloudflare Worker Proxy pada kolom Endpoint API.'
      );
    }

    if (!res.ok) {
      const errMsg = await parseDeepSeekHttpError(res);
      throw new Error(errMsg);
    }

    updateApiStatusBadge('connected');
    showToast(`Koneksi DeepSeek API (${DEEPSEEK_MODEL}) berhasil!`, 'success');
  } catch (err) {
    updateApiStatusBadge('error');
    console.error('Detail Error DeepSeek API:', err);
    showToast(`Koneksi API gagal: ${err.message}`, 'error', 7000);
  }
}

function updateApiStatusBadge(mode) {
  const badge = document.getElementById('apiStatusBadge');
  if (!badge) return;

  const map = {
    empty: {
      cls: 'bg-slate-100 text-slate-600',
      dot: 'bg-slate-400',
      text: 'API Key Belum Diisi',
    },
    saved: {
      cls: 'bg-sky-100 text-sky-800',
      dot: 'bg-sky-500',
      text: 'API Key Tersimpan (Belum Diuji)',
    },
    testing: {
      cls: 'bg-amber-100 text-amber-800',
      dot: 'bg-amber-500 animate-ping',
      text: 'Menguji Koneksi...',
    },
    connected: {
      cls: 'bg-emerald-100 text-emerald-800',
      dot: 'bg-emerald-500',
      text: `Terhubung (${DEEPSEEK_MODEL})`,
    },
    error: {
      cls: 'bg-rose-100 text-rose-800',
      dot: 'bg-rose-500',
      text: 'Koneksi Gagal',
    },
  };

  const cfg = map[mode] || map.empty;
  badge.className = `inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${cfg.cls}`;
  badge.innerHTML = `<span class="w-2 h-2 rounded-full ${cfg.dot}"></span>${cfg.text}`;
}

// =========================================================================
// 6. PROSES SATU SISWA & ANTREAN SEMUA SISWA
// =========================================================================
async function processSingleStudent(studentId) {
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return false;

  const imgData = imageCache.get(studentId);
  if (!imgData) {
    showToast(`Foto Siswa ${studentId} belum tersedia. Silakan upload ulang.`, 'warning');
    return false;
  }

  if (!getApiKey()) {
    showToast('Isi DeepSeek API Key terlebih dahulu di panel atas.', 'warning');
    document.getElementById('apiKeyInput')?.focus();
    return false;
  }

  student.status = 'memproses';
  student.errorMsg = '';
  renderStudentCard(student);
  updateStats();

  try {
    const n = state.config.jumlahSoal;
    const detected = await callDeepSeekVision(imgData, n);

    for (let i = 0; i < n; i++) {
      student.answers[i] = detected[i];
    }

    student.status = computeStudentStatus(student);
    student.errorMsg = '';
    saveState();
    renderStudentCard(student);
    renderMatrixTable();
    updateStats();
    return true;
  } catch (err) {
    student.status = 'error';
    student.errorMsg = err.message;
    saveState();
    renderStudentCard(student);
    updateStats();
    showToast(`Siswa ${studentId} gagal diproses: ${err.message}`, 'error', 6000);
    return false;
  }
}

async function processAllUploadedStudents() {
  if (isBatchRunning) return;
  if (!getApiKey()) {
    showToast('Masukkan DeepSeek API Key terlebih dahulu.', 'warning');
    document.getElementById('apiKeyInput')?.focus();
    return;
  }

  const candidates = state.students.filter(
    (s) => s.hasImage && imageCache.has(s.id) && (s.status === 'siap' || s.status === 'error')
  );

  let queue = candidates;
  if (queue.length === 0) {
    const allWithImages = state.students.filter((s) => s.hasImage && imageCache.has(s.id));
    if (allWithImages.length === 0) {
      showToast('Belum ada foto lembar jawaban yang diupload.', 'warning');
      return;
    }
    const ok = confirm(
      `Semua (${allWithImages.length}) foto sudah pernah diproses. Apakah Anda ingin memproses ulang semuanya?`
    );
    if (!ok) return;
    queue = allWithImages;
  }

  isBatchRunning = true;
  stopBatchRequested = false;

  const processBtn = document.getElementById('processAllBtn');
  const stopBtn = document.getElementById('stopQueueBtn');
  const progressWrap = document.getElementById('batchProgressWrap');
  const progressText = document.getElementById('batchProgressText');
  const progressPercent = document.getElementById('batchProgressPercent');
  const progressBar = document.getElementById('batchProgressBar');

  processBtn.disabled = true;
  stopBtn.classList.remove('hidden');
  progressWrap.classList.remove('hidden');

  let successCount = 0;

  for (let i = 0; i < queue.length; i++) {
    if (stopBatchRequested) {
      showToast('Antrean pemrosesan dihentikan oleh pengguna.', 'warning');
      break;
    }

    const stu = queue[i];
    const pct = Math.round((i / queue.length) * 100);
    progressText.textContent = `Memproses Siswa ${stu.id}${stu.name ? ` (${stu.name})` : ''} — ${i + 1} dari ${queue.length}...`;
    progressPercent.textContent = `${pct}%`;
    progressBar.style.width = `${pct}%`;

    const ok = await processSingleStudent(stu.id);
    if (ok) successCount++;

    if (i < queue.length - 1 && !stopBatchRequested) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  progressBar.style.width = '100%';
  progressPercent.textContent = '100%';
  progressText.textContent = `Selesai memproses ${successCount} dari ${queue.length} lembar jawaban.`;

  isBatchRunning = false;
  stopBatchRequested = false;
  processBtn.disabled = false;
  stopBtn.classList.add('hidden');

  showToast(`Proses massal selesai: ${successCount}/${queue.length} berhasil dibaca.`, 'success');

  setTimeout(() => {
    if (!isBatchRunning) progressWrap.classList.add('hidden');
  }, 4000);
}

// =========================================================================
// 7. RENDER GRID 40 SISWA
// =========================================================================
function renderStudentGrid() {
  const grid = document.getElementById('studentGrid');
  const filterVal = document.getElementById('studentFilterSelect')?.value || 'all';
  if (!grid) return;

  grid.innerHTML = '';

  const filtered = state.students.filter((stu) => {
    if (filterVal === 'all') return true;
    if (filterVal === 'uploaded') return stu.hasImage;
    return stu.status === filterVal;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full py-8 text-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg">
        Tidak ada siswa pada kategori filter ini.
      </div>
    `;
    return;
  }

  const fragment = document.createDocumentFragment();
  filtered.forEach((stu) => {
    const card = buildStudentCardElement(stu);
    fragment.appendChild(card);
  });
  grid.appendChild(fragment);
}

function buildStudentCardElement(stu) {
  const card = document.createElement('div');
  card.id = `student-card-${stu.id}`;
  card.className = 'rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-col gap-2.5 hover:border-indigo-300 transition';

  const statusMeta = getStatusMeta(stu.status);
  const imgUrl = imageCache.get(stu.id);
  const displayName = stu.name ? escapeHtml(stu.name) : `Siswa ${stu.id}`;

  card.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <span class="inline-flex items-center justify-center w-6 h-6 rounded-md bg-slate-800 text-white text-[11px] font-bold shrink-0">
            ${stu.id}
          </span>
          <p class="text-xs font-bold text-slate-800 truncate" title="${displayName}">
            ${displayName}
          </p>
        </div>
        ${stu.errorMsg ? `<p class="text-[10px] text-rose-600 mt-1 truncate" title="${escapeHtml(stu.errorMsg)}">${escapeHtml(stu.errorMsg)}</p>` : ''}
      </div>
      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${statusMeta.badge}">
        ${statusMeta.label}
      </span>
    </div>

    <div class="flex items-center gap-2.5">
      <div class="w-16 h-16 rounded-lg border border-slate-300 bg-white overflow-hidden shrink-0 flex items-center justify-center relative group">
        ${
          imgUrl
            ? `<img src="${imgUrl}" alt="Foto Siswa ${stu.id}" data-action="zoom" data-id="${stu.id}" class="w-full h-full object-cover cursor-zoom-in group-hover:opacity-85 transition" />`
            : `<span class="text-[10px] text-slate-400 text-center px-1 leading-tight">Belum ada foto</span>`
        }
      </div>

      <div class="flex-1 flex flex-col gap-1.5 min-w-0">
        <label class="w-full cursor-pointer text-center px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-50 border border-slate-300 hover:border-indigo-400 text-slate-700 text-[11px] font-semibold transition">
          ${imgUrl ? 'Ganti Foto' : 'Upload / Foto'}
          <input type="file" accept="image/*" data-action="upload" data-id="${stu.id}" class="hidden" />
        </label>

        <div class="flex gap-1.5">
          <button
            type="button"
            data-action="process"
            data-id="${stu.id}"
            ${!imgUrl || stu.status === 'memproses' ? 'disabled' : ''}
            class="flex-1 px-2 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-[11px] font-semibold transition"
          >
            ${stu.status === 'selesai' || stu.status === 'perlu_cek' ? 'Proses Ulang' : 'Proses AI'}
          </button>

          ${
            imgUrl
              ? `<button
                  type="button"
                  data-action="remove-img"
                  data-id="${stu.id}"
                  title="Hapus Foto"
                  class="px-2 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 text-[11px] font-bold transition"
                >&times;</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;

  return card;
}

function renderStudentCard(stu) {
  const existing = document.getElementById(`student-card-${stu.id}`);
  if (!existing) return;
  const updated = buildStudentCardElement(stu);
  existing.replaceWith(updated);
}

// =========================================================================
// 8. RENDER TABEL MATRIKS & EDITOR KOREKSI CEPAT (LIVE GRID)
// =========================================================================
function renderMatrixTable() {
  const thead = document.getElementById('matrixThead');
  const tbody = document.getElementById('matrixTbody');
  const reviewOnly = document.getElementById('tableFilterReviewOnly')?.checked;
  if (!thead || !tbody) return;

  const n = state.config.jumlahSoal;

  let headerHtml = `
    <tr>
      <th class="sticky-col-no px-2 py-2.5 text-center font-bold text-slate-700 border-b border-r border-slate-200 w-[44px]">No</th>
      <th class="sticky-col-name px-3 py-2.5 text-left font-bold text-slate-700 border-b border-r border-slate-200 min-w-[165px]">Nama Siswa</th>
      <th class="px-2 py-2.5 text-center font-bold text-slate-700 border-b border-r border-slate-200 min-w-[80px]">Status</th>
  `;
  for (let q = 1; q <= n; q++) {
    headerHtml += `<th class="px-1 py-2.5 text-center font-bold text-slate-700 border-b border-slate-200 min-w-[40px]">${q}</th>`;
  }
  headerHtml += `</tr>`;
  thead.innerHTML = headerHtml;

  const visibleStudents = reviewOnly
    ? state.students.filter((s) => s.status === 'perlu_cek')
    : state.students;

  if (visibleStudents.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${n + 3}" class="py-8 text-center text-slate-400 text-sm">
          Tidak ada siswa dengan status "Perlu Cek". Semua jawaban yang terbaca sudah bersih!
        </td>
      </tr>
    `;
    return;
  }

  const rowsHtml = visibleStudents
    .map((stu) => {
      const statusMeta = getStatusMeta(stu.status);
      const hasImg = imageCache.has(stu.id);
      const labelName = stu.name ? escapeHtml(stu.name) : `Siswa ${stu.id}`;

      let cellsHtml = '';
      for (let q = 0; q < n; q++) {
        const val = stu.answers[q] || '';
        const cellClass = getAnswerCellClass(val);
        cellsHtml += `
          <td class="p-1 text-center">
            <input
              type="text"
              maxlength="1"
              value="${val}"
              data-student="${stu.id}"
              data-q="${q}"
              class="ans-cell-input ${cellClass}"
              aria-label="Siswa ${stu.id} Soal ${q + 1}"
            />
          </td>
        `;
      }

      return `
        <tr class="hover:bg-slate-50/90">
          <td class="sticky-col-no px-2 py-1.5 text-center font-semibold text-slate-600 border-r border-slate-200">
            ${stu.id}
          </td>
          <td class="sticky-col-name px-3 py-1.5 border-r border-slate-200">
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-slate-800 truncate max-w-[125px]" title="${labelName}">${labelName}</span>
              ${
                hasImg
                  ? `<button type="button" data-action="zoom-from-table" data-id="${stu.id}" title="Lihat Foto Lembar Jawaban" class="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold shrink-0">Foto</button>`
                  : ''
              }
            </div>
          </td>
          <td class="px-2 py-1.5 text-center border-r border-slate-200">
            <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${statusMeta.badge}">
              ${statusMeta.label}
            </span>
          </td>
          ${cellsHtml}
        </tr>
      `;
    })
    .join('');

  tbody.innerHTML = rowsHtml;
}

function getAnswerCellClass(val) {
  if (val === '?') return 'ans-cell-question';
  if (val === '-') return 'ans-cell-dash';
  if (['A', 'B', 'C', 'D', 'E'].includes(val)) return 'ans-cell-valid';
  return '';
}

function updateStats() {
  const uploaded = state.students.filter((s) => s.hasImage).length;
  const done = state.students.filter((s) => s.status === 'selesai').length;
  const review = state.students.filter((s) => s.status === 'perlu_cek').length;
  const empty = state.students.filter((s) => s.status === 'belum_upload').length;

  document.getElementById('statUploaded').textContent = uploaded;
  document.getElementById('statDone').textContent = done;
  document.getElementById('statReview').textContent = review;
  document.getElementById('statEmpty').textContent = empty;
}

// =========================================================================
// 9. EKSPOR & COPY KE EXCEL (SHEET jwbnpg - SEL F13)
// =========================================================================
function buildTsvForExcel() {
  const n = state.config.jumlahSoal;
  const lines = state.students.map((stu) => {
    const active = stu.answers.slice(0, n);
    const hasAnyAnswer = active.some((v) => v !== '');

    if (!stu.hasImage && !hasAnyAnswer) {
      return Array(n).fill('').join('\t');
    }

    return active.map((val) => (val ? val.toUpperCase() : '')).join('\t');
  });
  return lines.join('\n');
}

async function copyTsvToClipboard() {
  const tsv = buildTsvForExcel();
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(tsv);
    } else {
      const ta = document.createElement('textarea');
      ta.value = tsv;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    showToast("Berhasil disalin! Buka Excel sheet 'jwbnpg', klik sel F13, lalu tekan Ctrl+V.", 'success', 6000);
  } catch {
    showToast('Gagal menyalin otomatis ke clipboard. Pastikan izin clipboard aktif.', 'error');
  }
}

function getExportFilePrefix() {
  const c = state.config;
  const parts = [c.jenisAsesmen, c.kelasRombel || c.tingkatKelas, c.mataPelajaran || 'Mapel']
    .map((s) => s.trim().replace(/[^a-zA-Z0-9_-]+/g, '_'))
    .filter(Boolean);
  return `Rekap_jwbnpg_${parts.join('_')}`;
}

function downloadCsv() {
  const n = state.config.jumlahSoal;
  const c = state.config;

  const metaLines = [
    `"Tingkat Kelas","${csvSafe(c.tingkatKelas)}"`,
    `"Program Keahlian","${csvSafe(c.programKeahlian)}"`,
    `"Jenis Asesmen","${csvSafe(c.jenisAsesmen)}"`,
    `"Mata Pelajaran","${csvSafe(c.mataPelajaran)}"`,
    `"Kelas Rombel","${csvSafe(c.kelasRombel)}"`,
    `"Jumlah Soal PG","${n}"`,
    '',
  ];

  const headers = ['No', 'Nama Siswa', 'Status', ...Array.from({ length: n }, (_, i) => `Soal ${i + 1}`)];
  const dataLines = state.students.map((stu) => {
    const row = [
      stu.id,
      csvSafe(stu.name || `Siswa ${stu.id}`),
      getStatusMeta(stu.status).label,
      ...stu.answers.slice(0, n),
    ];
    return row.map((v) => `"${v}"`).join(',');
  });

  const csvContent = '\uFEFF' + [...metaLines, headers.join(','), ...dataLines].join('\r\n');
  triggerDownload(csvContent, `${getExportFilePrefix()}.csv`, 'text/csv;charset=utf-8;');
  showToast('File rekap .CSV berhasil diunduh.', 'success');
}

function downloadJson() {
  const n = state.config.jumlahSoal;
  const payload = {
    exportedAt: new Date().toISOString(),
    config: state.config,
    students: state.students.map((s) => ({
      no: s.id,
      name: s.name || `Siswa ${s.id}`,
      status: s.status,
      answers: s.answers.slice(0, n),
    })),
  };

  triggerDownload(JSON.stringify(payload, null, 2), `${getExportFilePrefix()}.json`, 'application/json');
  showToast('File rekap .JSON berhasil diunduh.', 'success');
}

function triggerDownload(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvSafe(text) {
  return String(text || '').replace(/"/g, '""');
}

// =========================================================================
// 10. MODAL ZOOM FOTO & PASTE NAMA SISWA
// =========================================================================
function openImageModal(studentId) {
  const stu = state.students.find((s) => s.id === studentId);
  const imgUrl = imageCache.get(studentId);
  if (!stu || !imgUrl) return;

  const modal = document.getElementById('imageModal');
  const img = document.getElementById('modalImage');
  const title = document.getElementById('modalTitle');
  const subtitle = document.getElementById('modalSubtitle');
  const zoomBtn = document.getElementById('modalZoomToggleBtn');
  const preview = document.getElementById('modalAnswersPreview');

  title.textContent = `Lembar Jawaban — Siswa ${stu.id}${stu.name ? `: ${stu.name}` : ''}`;
  subtitle.textContent = `${state.config.kelasRombel || state.config.tingkatKelas} • ${state.config.mataPelajaran || 'Mata Pelajaran'} (${state.config.jumlahSoal} Soal)`;

  img.src = imgUrl;
  img.classList.remove('img-zoomed');
  zoomBtn.textContent = 'Perbesar (2x)';

  const n = state.config.jumlahSoal;
  const chips = stu.answers
    .slice(0, n)
    .map((val, idx) => {
      let cls = 'bg-white border-slate-300 text-slate-700';
      if (val === '?') cls = 'bg-amber-200 border-amber-400 text-amber-950 font-bold';
      if (val === '-') cls = 'bg-rose-100 border-rose-300 text-rose-800 font-bold';
      return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded border ${cls}"><span class="text-slate-400">${idx + 1}:</span>${val || '·'}</span>`;
    })
    .join(' ');

  preview.innerHTML = `<div class="flex flex-wrap items-center gap-1.5"><span class="font-semibold text-slate-600 mr-1">Hasil AI:</span>${chips}</div>`;

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

function closeImageModal() {
  const modal = document.getElementById('imageModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function openPasteNamesModal() {
  const modal = document.getElementById('pasteNamesModal');
  const ta = document.getElementById('pasteNamesTextarea');
  ta.value = state.students.map((s) => s.name).join('\n').trimEnd();
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  ta.focus();
}

function closePasteNamesModal() {
  const modal = document.getElementById('pasteNamesModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// =========================================================================
// 11. TOAST NOTIFICATION & HELPERS
// =========================================================================
function showToast(message, type = 'info', duration = 3800) {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const styles = {
    success: 'bg-emerald-600 text-white border-emerald-700',
    warning: 'bg-amber-500 text-slate-950 border-amber-600',
    error: 'bg-rose-600 text-white border-rose-700',
    info: 'bg-slate-800 text-white border-slate-900',
  };

  const el = document.createElement('div');
  el.className = `toast-item pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-xs sm:text-sm font-medium leading-snug ${styles[type] || styles.info}`;
  el.textContent = message;

  container.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, duration);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================================
// 12. EVENT LISTENERS & INISIALISASI
// =========================================================================
function syncConfigInputsFromState() {
  const apiKey = getApiKey();
  document.getElementById('apiKeyInput').value = apiKey;
  updateApiStatusBadge(apiKey ? 'saved' : 'empty');

  const endpointEl = document.getElementById('apiEndpointInput');
  if (endpointEl) {
    endpointEl.value = getApiEndpoint();
  }

  document.getElementById('tingkatKelasSelect').value = state.config.tingkatKelas;
  document.getElementById('programKeahlianSelect').value = state.config.programKeahlian;
  document.getElementById('jenisAsesmenSelect').value = state.config.jenisAsesmen;
  document.getElementById('mataPelajaranInput').value = state.config.mataPelajaran;
  document.getElementById('kelasRombelInput').value = state.config.kelasRombel;

  const radio = document.querySelector(`input[name="jumlahSoal"][value="${state.config.jumlahSoal}"]`);
  if (radio) radio.checked = true;
}

function bindEvents() {
  const apiInput = document.getElementById('apiKeyInput');
  apiInput.addEventListener('input', (e) => {
    setApiKey(e.target.value);
    updateApiStatusBadge(e.target.value.trim() ? 'saved' : 'empty');
  });

  const endpointInput = document.getElementById('apiEndpointInput');
  if (endpointInput) {
    endpointInput.addEventListener('input', (e) => {
      setApiEndpoint(e.target.value);
    });
  }

  document.getElementById('toggleApiKeyBtn').addEventListener('click', (e) => {
    const isHidden = apiInput.type === 'password';
    apiInput.type = isHidden ? 'text' : 'password';
    e.target.textContent = isHidden ? 'Sembunyikan' : 'Tampilkan';
  });

  document.getElementById('testApiKeyBtn').addEventListener('click', testApiConnection);

  const bindConfig = (id, key) => {
    document.getElementById(id).addEventListener('input', (e) => {
      state.config[key] = e.target.value;
      saveState();
    });
  };
  bindConfig('tingkatKelasSelect', 'tingkatKelas');
  bindConfig('programKeahlianSelect', 'programKeahlian');
  bindConfig('jenisAsesmenSelect', 'jenisAsesmen');
  bindConfig('mataPelajaranInput', 'mataPelajaran');
  bindConfig('kelasRombelInput', 'kelasRombel');

  document.querySelectorAll('input[name="jumlahSoal"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.config.jumlahSoal = Number(e.target.value);
      refreshAllStatuses();
      saveState();
      renderStudentGrid();
      renderMatrixTable();
      updateStats();
    });
  });

  const grid = document.getElementById('studentGrid');
  grid.addEventListener('change', async (e) => {
    const target = e.target;
    if (target.dataset.action !== 'upload') return;

    const studentId = Number(target.dataset.id);
    const file = target.files && target.files[0];
    if (!file) return;

    const stu = state.students.find((s) => s.id === studentId);
    if (!stu) return;

    try {
      const compressedDataUrl = await compressImageFile(file, 1200, 0.85);
      imageCache.set(studentId, compressedDataUrl);
      await ImageStore.put(studentId, compressedDataUrl);

      stu.hasImage = true;
      stu.status = 'siap';
      stu.errorMsg = '';
      saveState();
      renderStudentCard(stu);
      renderMatrixTable();
      updateStats();
      showToast(`Foto Siswa ${studentId} siap diproses.`, 'info', 2200);
    } catch (err) {
      showToast(`Gagal memuat foto Siswa ${studentId}: ${err.message}`, 'error');
    } finally {
      target.value = '';
    }
  });

  grid.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;

    const action = target.dataset.action;
    const studentId = Number(target.dataset.id);

    if (action === 'zoom') {
      openImageModal(studentId);
    } else if (action === 'process') {
      await processSingleStudent(studentId);
    } else if (action === 'remove-img') {
      const stu = state.students.find((s) => s.id === studentId);
      if (!stu) return;
      imageCache.delete(studentId);
      await ImageStore.remove(studentId);
      stu.hasImage = false;
      stu.errorMsg = '';
      stu.status = computeStudentStatus(stu);
      saveState();
      renderStudentCard(stu);
      renderMatrixTable();
      updateStats();
    }
  });

  document.getElementById('studentFilterSelect').addEventListener('change', renderStudentGrid);
  document.getElementById('toggleGridBtn').addEventListener('click', (e) => {
    isGridCollapsed = !isGridCollapsed;
    grid.classList.toggle('hidden', isGridCollapsed);
    e.target.textContent = isGridCollapsed ? 'Tampilkan Grid (40)' : 'Sembunyikan Grid';
  });

  document.getElementById('processAllBtn').addEventListener('click', processAllUploadedStudents);
  document.getElementById('stopQueueBtn').addEventListener('click', () => {
    stopBatchRequested = true;
  });

  const tbody = document.getElementById('matrixTbody');
  tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="zoom-from-table"]');
    if (btn) {
      openImageModal(Number(btn.dataset.id));
    }
  });

  tbody.addEventListener('input', (e) => {
    const input = e.target;
    if (!input.classList.contains('ans-cell-input')) return;

    const studentId = Number(input.dataset.student);
    const qIdx = Number(input.dataset.q);
    const cleaned = sanitizeAnswerChar(input.value);

    input.value = cleaned;
    input.className = `ans-cell-input ${getAnswerCellClass(cleaned)}`;

    const stu = state.students.find((s) => s.id === studentId);
    if (!stu) return;

    stu.answers[qIdx] = cleaned;
    const prevStatus = stu.status;
    stu.status = computeStudentStatus(stu);
    saveState();

    if (prevStatus !== stu.status) {
      renderStudentCard(stu);
      updateStats();
      const row = input.closest('tr');
      const statusBadge = row?.querySelector('td:nth-child(3) span');
      if (statusBadge) {
        const meta = getStatusMeta(stu.status);
        statusBadge.className = `inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${meta.badge}`;
        statusBadge.textContent = meta.label;
      }
    }

    if (cleaned) {
      const nextInput = tbody.querySelector(`input[data-student="${studentId}"][data-q="${qIdx + 1}"]`);
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    }
  });

  tbody.addEventListener('keydown', (e) => {
    const input = e.target;
    if (!input.classList.contains('ans-cell-input')) return;

    const studentId = Number(input.dataset.student);
    const qIdx = Number(input.dataset.q);
    let nextEl = null;

    if (e.key === 'ArrowRight') {
      nextEl = tbody.querySelector(`input[data-student="${studentId}"][data-q="${qIdx + 1}"]`);
    } else if (e.key === 'ArrowLeft') {
      nextEl = tbody.querySelector(`input[data-student="${studentId}"][data-q="${qIdx - 1}"]`);
    } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
      nextEl = tbody.querySelector(`input[data-student="${studentId + 1}"][data-q="${qIdx}"]`);
    } else if (e.key === 'ArrowUp') {
      nextEl = tbody.querySelector(`input[data-student="${studentId - 1}"][data-q="${qIdx}"]`);
    }

    if (nextEl) {
      e.preventDefault();
      nextEl.focus();
      nextEl.select();
    }
  });

  tbody.addEventListener('focusin', (e) => {
    if (e.target.classList.contains('ans-cell-input')) {
      e.target.select();
    }
  });

  document.getElementById('tableFilterReviewOnly').addEventListener('change', renderMatrixTable);

  document.getElementById('copyTsvBtn').addEventListener('click', copyTsvToClipboard);
  document.getElementById('downloadCsvBtn').addEventListener('click', downloadCsv);
  document.getElementById('downloadJsonBtn').addEventListener('click', downloadJson);

  document.getElementById('resetClassBtn').addEventListener('click', async () => {
    const ok = confirm(
      'Reset seluruh data kelas ini (nama siswa, foto lembar jawaban, dan seluruh hasil jawaban)?\n\nCatatan: API Key DeepSeek Anda tetap tersimpan.'
    );
    if (!ok) return;

    state = createDefaultState();
    imageCache.clear();
    await ImageStore.clear();
    saveState();

    syncConfigInputsFromState();
    renderStudentGrid();
    renderMatrixTable();
    updateStats();
    showToast('Data kelas berhasil direset.', 'info');
  });

  document.getElementById('openPasteNamesBtn').addEventListener('click', openPasteNamesModal);
  document.getElementById('closePasteNamesBtn').addEventListener('click', closePasteNamesModal);
  document.getElementById('cancelPasteNamesBtn').addEventListener('click', closePasteNamesModal);

  document.getElementById('applyNamesBtn').addEventListener('click', () => {
    const raw = document.getElementById('pasteNamesTextarea').value;
    const lines = raw.split(/\r?\n/).map((l) => l.trim());
    state.students.forEach((stu, idx) => {
      stu.name = lines[idx] || '';
    });
    saveState();
    renderStudentGrid();
    renderMatrixTable();
    closePasteNamesModal();
    showToast('Daftar nama siswa berhasil diterapkan.', 'success');
  });

  document.getElementById('clearNamesBtn').addEventListener('click', () => {
    document.getElementById('pasteNamesTextarea').value = '';
  });

  document.getElementById('closeImageModalBtn').addEventListener('click', closeImageModal);
  document.getElementById('imageModal').addEventListener('click', (e) => {
    if (e.target.id === 'imageModal') closeImageModal();
  });

  const toggleZoom = () => {
    const img = document.getElementById('modalImage');
    const btn = document.getElementById('modalZoomToggleBtn');
    const zoomed = img.classList.toggle('img-zoomed');
    btn.textContent = zoomed ? 'Ukuran Normal (1x)' : 'Perbesar (2x)';
  };
  document.getElementById('modalZoomToggleBtn').addEventListener('click', toggleZoom);
  document.getElementById('modalImage').addEventListener('click', toggleZoom);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeImageModal();
      closePasteNamesModal();
    }
  });
}

async function initApp() {
  syncConfigInputsFromState();
  bindEvents();

  const savedImages = await ImageStore.getAll();
  savedImages.forEach((dataUrl, id) => {
    imageCache.set(Number(id), dataUrl);
  });

  state.students.forEach((stu) => {
    stu.hasImage = imageCache.has(stu.id);
    stu.status = computeStudentStatus(stu);
  });

  renderStudentGrid();
  renderMatrixTable();
  updateStats();
}

document.addEventListener('DOMContentLoaded', initApp);