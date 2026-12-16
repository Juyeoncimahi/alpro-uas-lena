-- Jalankan di Supabase > SQL Editor.

-- 1) Izinkan website MEMBACA data.
alter table public."Alpro IoT" enable row level security;

create policy "Boleh baca data" on public."Alpro IoT"
  for select to anon using (true);

-- 2) Jika ESP32 gagal mengirim data setelah RLS aktif, tambahkan juga:
create policy "Boleh kirim data" on public."Alpro IoT"
  for insert to anon with check (true);

-- 3) Aktifkan REALTIME agar website langsung menerima data baru.
alter publication supabase_realtime add table public."Alpro IoT";
