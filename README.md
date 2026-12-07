# Auto-Scan Lembar Jawaban PG — Format Excel `jwbnpg`

Aplikasi web **100% client-side** (HTML5, Tailwind CSS via CDN, Vanilla JS ES6+) untuk memindai foto lembar jawaban pilihan ganda (PG) hingga **40 siswa** menggunakan **Gemini 2.5 Flash Vision API** dan menyalin hasilnya langsung ke file Excel sheet **`jwbnpg`** (mulai sel **`F13`**).

## Fitur Utama

1. **Identitas & Konfigurasi Asesmen**: Simpan API Key Gemini di `localStorage` browser, pilih Tingkat Kelas (`X`, `XI`, `XII`), Program Keahlian (`PPLG`, `MPLB`, `Perhotelan`), Jenis Asesmen (`ASTS`/`ASAS` Ganjil/Genap), Mata Pelajaran, Rombel, serta jumlah soal (`20`, `25`, atau `30` soal).
2. **Grid Upload 40 Siswa**: Mendukung kamera HP maupun unggah galeri, fitur **Paste Daftar Nama Siswa** langsung dari Excel, preview zoom 2x, dan antrean proses AI otomatis dengan jeda aman rate-limit.
3. **Kompresi Otomatis di Browser**: Foto otomatis di-resize maksimal lebar `1200px` (JPEG kualitas 85%) via HTML5 Canvas sebelum dikirim ke API.
4. **Live Grid Editor**: Edit manual langsung di tabel (mendukung tombol panah keyboard), highlight otomatis kuning untuk tanda `?` (ganda/meragukan) dan merah muda untuk tanda `-` (kosong).
5. **Ekspor Cepat ke Excel (`jwbnpg`)**:
   - **Salin Semua Jawaban (TSV)**: Baris siswa yang belum diupload tetap berisi tab kosong agar Siswa 1–40 tetap sejajar saat di-paste di sel **`F13`**.
   - Unduh rekap ke `.CSV` atau `.JSON`.
6. **Autosave Penuh**: Progres jawaban tersimpan di `localStorage` dan foto terkompresi disimpan di `IndexedDB` browser.

---

## Cara Penggunaan Singkat

1. Dapatkan Gemini API Key melalui [Google AI Studio](https://aistudio.google.com/), tempel pada kolom **Gemini API Key**, lalu klik **Uji Koneksi API**.
2. Lengkapi identitas asesmen dan pilih jumlah soal (`20`, `25`, atau `30`).
3. *(Opsional)* Klik **Paste Daftar Nama Siswa** lalu tempel 1 kolom daftar nama dari Excel.
4. Upload atau foto lembar jawaban pada slot **Siswa 1 s.d. 40**, lalu klik **Proses Semua Foto yang Diupload**.
5. Periksa sel berwarna kuning (`?`) atau merah muda (`-`) pada **Tabel Hasil**, klik tombol **Foto** untuk mencocokkan, dan perbaiki langsung jika perlu.
6. Klik **Salin Semua Jawaban (Format Excel jwbnpg)**, buka file Excel Anda pada sheet **`jwbnpg`**, klik sel **`F13`**, lalu tekan **`Ctrl+V`**.