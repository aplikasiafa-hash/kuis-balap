// Contoh paket soal & materi (bisa dihapus/diganti guru)
export const SAMPLE_PKG = {
  title: 'Contoh · Berpikir Komputasional & TIK',
  mapel: 'Informatika',
  kelas: 'X',
  questions: [
    { text: 'Memecah masalah besar menjadi bagian-bagian yang lebih kecil disebut…', opts: ['Abstraksi', 'Dekomposisi', 'Pengenalan Pola', 'Algoritma'], key: 1, exp: 'Dekomposisi = memecah masalah kompleks menjadi bagian kecil yang lebih mudah diselesaikan.' },
    { text: 'Dokter mendiagnosis penyakit pasien dengan melihat kemiripan gejala pasien sebelumnya. Ini adalah…', opts: ['Dekomposisi', 'Abstraksi', 'Algoritma', 'Pengenalan Pola'], key: 3, exp: 'Mencari kesamaan/pola dari kasus sebelumnya disebut pengenalan pola.' },
    { text: 'Mengambil informasi penting dan mengabaikan detail yang tidak relevan disebut…', opts: ['Abstraksi', 'Kompilasi', 'Dekomposisi', 'Debugging'], key: 0, exp: 'Abstraksi = fokus pada hal penting, membuang detail yang tidak perlu.' },
    { text: 'Langkah-langkah terurut untuk menyelesaikan tugas dari awal sampai akhir disebut…', opts: ['Pengenalan Pola', 'Algoritma', 'Abstraksi', 'Variabel'], key: 1, exp: 'Algoritma adalah urutan langkah logis untuk menyelesaikan masalah.' },
    { text: 'Aplikasi perkantoran yang paling tepat dipakai untuk membuat surat resmi adalah…', opts: ['Microsoft PowerPoint', 'Microsoft Access', 'Microsoft Excel', 'Microsoft Word'], key: 3, exp: 'Word adalah pengolah kata, cocok untuk surat dan dokumen.' },
    { text: 'Aplikasi yang digunakan untuk mengolah angka dan membuat tabel perhitungan adalah…', opts: ['Microsoft Excel', 'Microsoft Word', 'Paint', 'Notepad'], key: 0, exp: 'Excel adalah aplikasi lembar kerja (spreadsheet).' },
    { text: 'Perangkat keras yang berfungsi sebagai "otak" komputer adalah…', opts: ['Monitor', 'Keyboard', 'CPU (Prosesor)', 'Printer'], key: 2, exp: 'CPU memproses semua instruksi komputer.' },
    { text: 'Satuan data terkecil dalam komputer adalah…', opts: ['Byte', 'Bit', 'Kilobyte', 'Megabyte'], key: 1, exp: '1 byte = 8 bit. Bit (0 atau 1) adalah satuan terkecil.' },
    { text: 'Berikut yang termasuk perangkat masukan (input) adalah…', opts: ['Speaker', 'Monitor', 'Mouse', 'Proyektor'], key: 2, exp: 'Mouse memasukkan perintah ke komputer; lainnya perangkat keluaran.' },
    { text: 'Tindakan yang tepat untuk menjaga keamanan data pribadi saat online adalah…', opts: ['Membagikan kata sandi ke teman dekat', 'Memakai kata sandi yang sama di semua akun', 'Tidak membagikan kata sandi dan OTP kepada siapa pun', 'Mengunggah foto KTP ke media sosial'], key: 2, exp: 'Kata sandi & OTP bersifat rahasia — jangan pernah dibagikan.' },
  ],
};

export const SAMPLE_MATERI = {
  order: true,
  buildings: [
    { name: 'Perpustakaan Pusat', title: 'Dekomposisi', img: '', video: '', body: '# Apa itu dekomposisi?\nDekomposisi adalah **memecah masalah besar** menjadi bagian-bagian kecil yang lebih mudah diselesaikan.\n\n# Contoh\n- Membersihkan kelas: menyapu, mengepel, merapikan meja, membuang sampah\n- Membuat nasi goreng: siapkan bahan, potong bumbu, tumis, masukkan nasi, sajikan\n\nDengan memecah masalah, pekerjaan bisa **dibagi** ke beberapa orang dan lebih cepat selesai.' },
    { name: 'Laboratorium Sains', title: 'Pengenalan Pola', img: '', video: '', body: '# Apa itu pengenalan pola?\nPengenalan pola adalah **mencari kesamaan** atau keteraturan dari beberapa masalah atau data.\n\n# Contoh\n- Dokter mengenali penyakit dari gejala yang mirip dengan pasien sebelumnya\n- Barisan 2, 4, 6, 8, … → polanya bertambah 2\n\nPola membantu kita menyelesaikan masalah baru dengan cara yang **sudah terbukti**.' },
    { name: 'Museum Sejarah', title: 'Abstraksi', img: '', video: '', body: '# Apa itu abstraksi?\nAbstraksi adalah **mengambil informasi penting** dan **mengabaikan detail** yang tidak diperlukan.\n\n# Contoh\n- Peta jalan hanya menampilkan jalan & tempat penting, bukan setiap pohon\n- Ikon "rumah" di HP tidak perlu menggambar setiap genteng\n\nAbstraksi membuat masalah lebih **sederhana** untuk dipahami.' },
    { name: 'Menara Teknologi', title: 'Algoritma', img: '', video: '', body: '# Apa itu algoritma?\nAlgoritma adalah **urutan langkah logis** untuk menyelesaikan masalah dari awal sampai akhir.\n\n# Ciri algoritma yang baik\n- Langkahnya jelas dan tidak ambigu\n- Urutannya benar\n- Punya titik mulai dan titik selesai\n\nResep masakan dan petunjuk arah adalah contoh algoritma sehari-hari.' },
    { name: 'Balai Seni', title: 'Etika & Keamanan Digital', img: '', video: '', body: '# Bijak di dunia digital\n- **Jangan bagikan** kata sandi dan kode OTP kepada siapa pun\n- Gunakan kata sandi yang kuat dan berbeda untuk tiap akun\n- Periksa kebenaran informasi sebelum membagikan (hindari hoaks)\n- Hormati karya orang lain, cantumkan sumber\n\n*Gunakan teknologi sebagai alat bantu, bukan sebagai pengganti kemampuanmu.*' },
  ],
};
