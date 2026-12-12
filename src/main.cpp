#include <Arduino.h>
#include <ESP32Servo.h>
#include <Wire.h>
#include <VL53L0X.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <time.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFiClientSecure.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"

// ----------------------------
// Definisi Server
String serverUrl; // dibaca dari Preferences di setup(), setelah itu hanya dibaca

// ----------------------------
// Definisi Variabel yang boleh diubah
#define MAX_JADWAL 3
#define intervalbacaSensor 1000
#define intervalKirimData 10000
#define delayLoop 250
#define intervalCekJadwal 30000
#define durasiBukaManual 10000
#define JARAK_KOSONG_CM 20.0
#define JARAK_PENUH_CM 3.0

// Pengaturan HTTP
// Timeout boleh lebih longgar karena HTTPS lewat internet (handshake TLS lambat)
// dan sekarang berjalan di task terpisah, jadi tidak menghambat servo/relay.
#define HTTP_TIMEOUT_MS 4000
#define BACKOFF_DASAR_MS 5000     // jeda dasar setelah gagal
#define BACKOFF_MAKS_LEVEL 4      // jeda: 10s, 20s, 40s, 80s, lalu tetap 80s
#define MAX_LOG_TERTUNDA 10       // feeding log yang disimpan saat server mati
#define QUEUE_PANJANG 10

// ----------------------------
// Definisi PIN
#define pin_Button 27
#define pin_IN1 26
#define pin_IN2 25
#define pin_Servo 4
#define pinXSHUTSensor 18

// ----------------------------
// Definisi konfigurasi NTP
const char* ntpServer = "pool.ntp.org";
const long gmtOffset_sec = 7 * 3600;
const int daylightOffset_sec = 0;

// ----------------------------
// Struktur data
struct JadwalPakan {
  String feedingTime;
  int durationSeconds;
};

// Pesan dari loop() ke task HTTP
struct Pesan {
  char jenis;        // 'S' = data sensor, 'F' = feeding log
  uint16_t jarakMm;  // dipakai jenis 'S'
  float durasi;      // dipakai jenis 'F' (detik)
  char src[12];      // dipakai jenis 'F' ("SCHEDULED" / "MANUAL")
};

// ----------------------------
// Definisi Global Variabel
bool sensorTerhubung = true;
bool sistemTerpicu = false;
volatile uint16_t pakanJarak = 0;
String waktuTerakhirTerpicu = ""; // Mencegah pakan terpicu berulang di menit yang sama
String jsonJadwalLama = "";       // hanya diubah di setup() dan taskHttp
String triggerSourcePakan;
String deviceKey;

String waktuLokal;
int jumlahJadwal = 0;
JadwalPakan daftarJadwal[MAX_JADWAL];

uint32_t durasiBuka = 0;

uint32_t lastloop = 0;
uint32_t lastbacaSensor = 0;
uint32_t lastbukaPakan = 0;
uint32_t lastinisiasiSensor = 0;
uint32_t lastkirimData = 0;

// ----------------------------
// Pembuatan Objek
Servo servo;
VL53L0X sensor;
Preferences preferences;
struct tm timeinfo;

// PENTING: setelah setup() selesai, client ini HANYA dipakai oleh taskHttp
WiFiClientSecure client;

QueueHandle_t qKirim;            // antrian loop() -> task HTTP
SemaphoreHandle_t jadwalMutex;   // melindungi daftarJadwal & jumlahJadwal

// ----------------------------
// Fungsi Jadwal (thread-safe)
bool parseJadwalServer(const String& jsonPayload, JadwalPakan* out, int& n) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonPayload);

  if (err || !(doc["success"] == true)) {
    Serial.printf("❌ Gagal parsing JSON jadwal. Error: %s\n", err.c_str());
    return false;
  }

  JsonArray schedules = doc["data"];
  n = 0;

  for (JsonObject sch : schedules) {
    if (n >= MAX_JADWAL) {
      Serial.println("⚠️ Batas Jadwal sudah tercapai, mengabaikan sisanya");
      break;
    }

    String waktu = sch["feedingTime"] | "";
    if (waktu != "") {
      out[n].feedingTime = waktu;
      out[n].durationSeconds = sch["durationSeconds"] | 10;
      n++;
    }
  }
  return true;
}

void terapkanJadwal(const JadwalPakan* baru, int n) {
  xSemaphoreTake(jadwalMutex, portMAX_DELAY);
  for (int i = 0; i < n; i++) daftarJadwal[i] = baru[i];
  jumlahJadwal = n;
  xSemaphoreGive(jadwalMutex);
  Serial.printf("✅ Berhasil memuat %d jadwal ke dalam ESP32. \n", n);
}

// Dipanggil dari loop(): cari jadwal yang cocok dengan waktu sekarang
bool cariJadwalCocok(const String& waktu, uint32_t& durasiMs) {
  bool cocok = false;
  if (xSemaphoreTake(jadwalMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    for (int i = 0; i < jumlahJadwal; i++) {
      if (daftarJadwal[i].feedingTime == waktu) {
        durasiMs = (uint32_t)daftarJadwal[i].durationSeconds * 1000; // Konversi detik ke ms
        cocok = true;
        break;
      }
    }
    xSemaphoreGive(jadwalMutex);
  }
  return cocok;
}

// ----------------------------
// Fungsi Servo
void setServo(uint16_t sudut) { // sudut 0-180
  servo.write(sudut);
  Serial.printf("Servo Gerak ke: %do\n", sudut);
}

void inisiasiServo() {
  servo.setPeriodHertz(50);
  servo.attach(pin_Servo, 500, 2400);
  servo.write(0);
  Serial.println("Servo diinisiasi dan berada di posisi 0 derajat");
}

// ----------------------------
// Fungsi Relay
void setRelay(bool state) { // state: HIGH/LOW
  Serial.printf("Relay berada pada posisi %d\n", state);
  digitalWrite(pin_IN1, state);
  digitalWrite(pin_IN2, state);
}

// ----------------------------
// Fungsi buka tutup Pakan
void bukaPakan(bool state) { // state: true/false
  if (state) {
    setRelay(LOW);
    setServo(180);
  } else {
    setRelay(HIGH);
    setServo(0);
  }
}

// ----------------------------
// Fungsi Sensor VL53L0X
void inisiasiSensor() {
  sensor.setTimeout(50);
  sensor.stopContinuous();
  digitalWrite(pinXSHUTSensor, LOW);
  delay(10);
  digitalWrite(pinXSHUTSensor, HIGH);
  delay(10);

  if (!sensor.init()) {
    Serial.println("Gagal menemukan sensor VL53 saat booting.");
    sensorTerhubung = false;
  } else {
    Serial.println("Sensor Berhasil Booting");
    sensor.startContinuous();
    sensorTerhubung = true;
  }
}

void bacaSensor() {
  if (sensorTerhubung) {
    uint16_t measure = sensor.readRangeContinuousMillimeters();
    if (measure <= 2000) {
      pakanJarak = measure;
      Serial.printf("Jarak : %d mm\n", pakanJarak);
    } else if (measure >= 65535) {
      Serial.printf("TIMEOUT, ada kabel lepas di sensor. Kode:%d\n", measure);
      sensorTerhubung = false;
    } else if (measure >= 8190) {
      Serial.printf("OUT OF RANGE. Kode:%d\n", measure);
    }
  } else {
    if (millis() - lastinisiasiSensor >= 10000) {
      lastinisiasiSensor = millis();
      Serial.println("Mencoba Reconnect Sensor...");
      inisiasiSensor();
    }
  }
}

// ============================================================
// BAGIAN HTTP -- semua fungsi di bawah ini HANYA dipanggil
// dari taskHttp (core 0), tidak pernah dari loop().
// ============================================================

// Backoff: hanya dipakai oleh taskHttp, jadi tidak perlu mutex
uint32_t serverRetryAt = 0;
uint8_t gagalBeruntun = 0;

bool serverBolehDicoba() {
  return serverUrl.length() > 0 &&
         WiFi.status() == WL_CONNECTED &&
         (int32_t)(millis() - serverRetryAt) >= 0;
}

void catatHasil(bool ok) {
  if (ok) {
    if (gagalBeruntun > 0) Serial.println("🟢 Server kembali terjangkau.");
    gagalBeruntun = 0;
    return;
  }
  if (gagalBeruntun < BACKOFF_MAKS_LEVEL) gagalBeruntun++;
  uint32_t jeda = (uint32_t)BACKOFF_DASAR_MS << gagalBeruntun;
  serverRetryAt = millis() + jeda;
  Serial.printf("🔴 Server tidak terjangkau. Coba lagi %lu detik lagi.\n", jeda / 1000UL);
}

// Siapkan koneksi HTTP dengan timeout
void siapkanHttp(HTTPClient& http, const String& url) {
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.begin(client, url);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  // http.addHeader("ngrok-skip-browser-warning", "true");
  http.addHeader("x-device-key", deviceKey);
}

// return true kalau server memberi respons (kode > 0)
bool kirimDataSensor(uint16_t jarakMm) {
  float jarakCm = jarakMm / 10.0;

  int remainingPct = map(jarakCm, JARAK_KOSONG_CM, JARAK_PENUH_CM, 0, 100);
  remainingPct = constrain(remainingPct, 0, 100); // Kunci agar nilainya selalu 0% - 100%

  String url = serverUrl + "/api/logs/telemetry";
  Serial.println("Mengirim data ke: " + url);

  HTTPClient http;
  siapkanHttp(http, url);
  http.addHeader("Content-Type", "application/json");

  JsonDocument doc;
  doc["distanceCm"] = round(jarakCm * 10.0) / 10.0;
  doc["remainingPct"] = remainingPct;

  String jsonData;
  serializeJson(doc, jsonData);
  Serial.println("Data JSON:" + jsonData);

  int code = http.POST(jsonData);
  if (code > 0) {
    Serial.printf("HTTP Response Code: %d (Sisa Pakan: %d%%)\n", code, remainingPct);
    String response = http.getString();
    Serial.println("Response Server:" + response);
  } else {
    Serial.printf("Gagal mengirim HTTP. Error: %s\n", http.errorToString(code).c_str());
  }
  http.end();
  return code > 0;
}

bool kirimFeedingLog(const Pesan& p) {
  String url = serverUrl + "/api/logs/feeding-event";

  HTTPClient http;
  siapkanHttp(http, url);
  http.addHeader("Content-Type", "application/json"); // Format JSON sesuai ekspektasi logController.js

  JsonDocument doc;
  doc["triggerSource"] = p.src;
  doc["durationSeconds"] = p.durasi;

  String jsonData;
  serializeJson(doc, jsonData);

  int code = http.POST(jsonData);
  if (code > 0) {
    Serial.printf("✅ Feeding Log HTTP Response Code: %d\n", code);
  } else {
    Serial.printf("❌ Gagal kirim Feeding Log. Error: %s\n", http.errorToString(code).c_str());
  }
  http.end();
  return code > 0;
}

bool cekJadwalServer() {
  String url = serverUrl + "/api/schedules";

  HTTPClient http;
  siapkanHttp(http, url);

  int code = http.GET();
  if (code == 200) {
    String payloadBaru = http.getString();
    if (payloadBaru != jsonJadwalLama) {
      JadwalPakan baru[MAX_JADWAL];
      int n = 0;
      if (parseJadwalServer(payloadBaru, baru, n)) {
        Serial.println("🔄 Perubahan jadwal terdeteksi! Memperbarui Preferences (Flash)...");
        jsonJadwalLama = payloadBaru;
        preferences.putString("schedules", payloadBaru);
        terapkanJadwal(baru, n);
      }
    }
  } else if (code > 0) {
    Serial.printf("❌ Gagal mengambil jadwal. HTTP Code: %d\n", code);
  } else {
    Serial.printf("❌ Gagal mengambil jadwal. Error: %s\n", http.errorToString(code).c_str());
  }
  http.end();
  return code > 0;
}

// Feeding log yang gagal terkirim ditampung di sini lalu dicoba lagi
Pesan logTertunda[MAX_LOG_TERTUNDA];
int jumlahLogTertunda = 0;

void simpanLogTertunda(const Pesan& p) {
  if (jumlahLogTertunda >= MAX_LOG_TERTUNDA) {
    // Penuh: buang yang paling lama
    for (int i = 1; i < MAX_LOG_TERTUNDA; i++) logTertunda[i - 1] = logTertunda[i];
    jumlahLogTertunda--;
  }
  logTertunda[jumlahLogTertunda++] = p;
}

void kirimLogTertunda() {
  if (jumlahLogTertunda == 0 || !serverBolehDicoba()) return;

  bool ok = kirimFeedingLog(logTertunda[0]);
  catatHasil(ok);
  if (ok) {
    for (int i = 1; i < jumlahLogTertunda; i++) logTertunda[i - 1] = logTertunda[i];
    jumlahLogTertunda--;
  }
}

// Task utama HTTP: tidur sampai ada pesan, lalu kirim
void taskHttp(void*) {
  Pesan p;
  uint32_t lastCek = millis() - intervalCekJadwal; // cek jadwal langsung di awal

  for (;;) {
    // 1. Ambil pesan dari loop() (tunggu maks 200 ms)
    if (xQueueReceive(qKirim, &p, pdMS_TO_TICKS(200)) == pdTRUE) {
      if (p.jenis == 'S') {
        // Data sensor boleh dibuang kalau server sedang tidak bisa dijangkau
        if (serverBolehDicoba()) catatHasil(kirimDataSensor(p.jarakMm));
      } else if (p.jenis == 'F') {
        // Feeding log penting: simpan dulu, kirim lewat kirimLogTertunda()
        simpanLogTertunda(p);
      }
    }

    // 2. Kirim feeding log yang menunggu
    kirimLogTertunda();

    // 3. Cek jadwal berkala
    if (millis() - lastCek >= intervalCekJadwal && serverBolehDicoba()) {
      lastCek = millis();
      catatHasil(cekJadwalServer());
    }
  }
}

// ----------------------------
// Fungsi untuk memasukkan pesan ke antrian (tidak pernah menunggu)
void antrikanSensor(uint16_t jarakMm) {
  Pesan p = {};
  p.jenis = 'S';
  p.jarakMm = jarakMm;
  if (xQueueSend(qKirim, &p, 0) != pdTRUE) Serial.println("Antrian penuh, data sensor dibuang.");
}

void antrikanFeedingLog(const String& src, float durasiDetik) {
  Pesan p = {};
  p.jenis = 'F';
  p.durasi = durasiDetik;
  strncpy(p.src, src.c_str(), sizeof(p.src) - 1);
  if (xQueueSend(qKirim, &p, 0) != pdTRUE) Serial.println("Antrian penuh, feeding log gagal diantrikan!");
}

// ----------------------------
// Inisiasi WiFi
void jalankanPortalAP() {
  WebServer server(80);
  WiFi.mode(WIFI_AP);
  WiFi.softAP("KIRA-Feeder-Setup", "");
  Serial.printf("IP Address: %s\n", WiFi.softAPIP().toString().c_str());
  // Halaman form HTML sangat ringkas
  server.on("/", HTTP_GET, [&]() {
    String html = "<html><body style='font-family:sans-serif;max-width:320px;margin:auto;padding:20px;'>"
                  "<h3>Setup KIRA Feeder</h3>"
                  "<form action='/save' method='POST'>"
                  "SSID WiFi:<br><input name='s' value='" + preferences.getString("ssid", "") + "' required style='width:100%;margin-bottom:10px;'><br>"
                  "Password WiFi:<br><input name='p' value='" + preferences.getString("pass", "") + "' type='password' style='width:100%;margin-bottom:10px;'><br>"
                  "Server URL:<br><input name='u' value='" + serverUrl + "' required style='width:100%;margin-bottom:15px;'><br>"
                  "X-Device-Key:<br><input name='k' type='password' placeholder='Kosongkan jika tidak ada perubahan' style='width:100%;margin-bottom:15px;'><br>"
                  "<button type='submit' style='width:100%; padding:10px;'>Simpan & Restart</button>"
                  "</form></body></html>";
    server.send(200, "text/html", html);
  });

  // Simpan ke Preferences dan restart
  server.on("/save", HTTP_POST, [&]() {
    preferences.putString("ssid", server.arg("s"));
    preferences.putString("pass", server.arg("p"));
    String urlBaru = server.arg("u");
    urlBaru.trim();
    while (urlBaru.endsWith("/")) { urlBaru.remove(urlBaru.length() - 1); } // Hapus trailing slash
    preferences.putString("serverUrl", urlBaru);

    String deviceKey = server.arg("k");
    if (deviceKey.length() > 0) {
      preferences.putString("deviceKey", deviceKey);
    }

    server.send(200, "text/html", "<h3>Tersimpan! ESP32 sedang restart...</h3>");
    delay(1500);
    ESP.restart();
  });

  server.begin();
  unsigned long waktuMulaiAP = millis();
  // Tunggu maksimal 3 menit (180 detik)
  while (millis() - waktuMulaiAP < 180000) {
    server.handleClient();
    delay(5);
  }
  ESP.restart();
}

void inisiasiWifi() {
  String savedSsid = preferences.getString("ssid", "");
  String savedPass = preferences.getString("pass", "");

  if (digitalRead(pin_Button) == HIGH || savedSsid == "") {
    Serial.println("🔄 Tombol ditekan saat boot! Membuka Portal WiFi...");
    jalankanPortalAP();
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(savedSsid.c_str(), savedPass.c_str());
  WiFi.setAutoReconnect(true);
}

// ----------------------------
// Fungsi Pewaktuan
String getwaktuLokal() {
  // Timeout 10 ms (default-nya 5000 ms, itu yang bikin loop macet saat WiFi mati)
  if (!getLocalTime(&timeinfo, 10)) {
    static uint32_t lastWarn = 0;
    if (millis() - lastWarn >= 10000) {
      lastWarn = millis();
      Serial.println("Waktu NTP belum tersedia");
    }
    return "";
  }

  char timeFormatted[6];
  strftime(timeFormatted, sizeof(timeFormatted), "%H:%M", &timeinfo);
  return String(timeFormatted);
}

// ----------------------------
void setup() {
  // Begin
  Serial.begin(115200);
  Wire.begin();

  // Objek FreeRTOS harus dibuat sebelum dipakai
  jadwalMutex = xSemaphoreCreateMutex();
  qKirim = xQueueCreate(QUEUE_PANJANG, sizeof(Pesan));

  // Inisiasi Pin (sebelum WiFi, karena inisiasiWifi() membaca tombol)
  pinMode(pinXSHUTSensor, OUTPUT);
  pinMode(pin_Button, INPUT_PULLDOWN);

  pinMode(pin_IN1, OUTPUT);
  pinMode(pin_IN2, OUTPUT);
  digitalWrite(pin_IN1, HIGH);
  digitalWrite(pin_IN2, HIGH);

  // Inisiasi Preference
  preferences.begin("feeder", false);
  serverUrl = preferences.getString("serverUrl", "");
  deviceKey = preferences.getString("deviceKey", "");

  jsonJadwalLama = preferences.getString("schedules", "");
  if (jsonJadwalLama.length() > 0) {
    Serial.println("📂 Memuat jadwal cadangan dari Preferences (Flash)...");
    JadwalPakan cadangan[MAX_JADWAL];
    int n = 0;
    if (parseJadwalServer(jsonJadwalLama, cadangan, n)) terapkanJadwal(cadangan, n);
  } else {
    Serial.println("ℹ️ Belum ada jadwal tersimpan di Preferences.");
  }

  client.setInsecure(); // Nonaktifkan verifikasi sertifikat SSL (untuk ngrok atau self-signed)

  // Inisiasi WiFi
  inisiasiWifi();
  configTime(gmtOffset_sec, daylightOffset_sec, ntpServer);

  // Panggil Fungsi untuk Setup
  inisiasiServo();
  inisiasiSensor();

  // Jalankan task HTTP di core 0 (loop() berjalan di core 1).
  // Stack besar (16 KB) karena TLS/HTTPS butuh banyak stack.
  xTaskCreatePinnedToCore(taskHttp, "http", 16384, NULL, 1, NULL, 0);

  Serial.println("Inisiasi Selesai");
}

// ----------------------------
void loop() {
  // Baca Sensor
  if (millis() - lastbacaSensor >= intervalbacaSensor) {
    lastbacaSensor = millis();
    bacaSensor();
  }

  // Kirim data sensor (hanya memasukkan ke antrian, tidak menunggu jaringan)
  if (millis() - lastkirimData >= intervalKirimData) {
    lastkirimData = millis();
    antrikanSensor(pakanJarak);
  }

  // main loop
  if (millis() - lastloop >= delayLoop) {
    lastloop = millis();

    // Penutupan Pakan -- dicek PALING DULU supaya tidak pernah terlambat
    if (sistemTerpicu && (millis() - lastbukaPakan >= durasiBuka)) {
      sistemTerpicu = false;
      bukaPakan(false);
      antrikanFeedingLog(triggerSourcePakan, durasiBuka / 1000.0);
    }

    waktuLokal = getwaktuLokal();

    // Pemicu: Jadwal
    if (waktuLokal != "" && !sistemTerpicu) {
      uint32_t durasiJadwal = 0;

      if (cariJadwalCocok(waktuLokal, durasiJadwal)) {
        if (waktuTerakhirTerpicu != waktuLokal) {
          waktuTerakhirTerpicu = waktuLokal;
          triggerSourcePakan = "SCHEDULED";
          durasiBuka = durasiJadwal;

          bukaPakan(true);
          lastbukaPakan = millis();
          sistemTerpicu = true;
          Serial.printf("⏰ Pakan Otomatis Terpicu pada Jadwal [%s]!\n", waktuLokal.c_str());
        }
      } else {
        // Di menit ini tidak ada jadwal yang cocok, reset pembatas menit
        waktuTerakhirTerpicu = "";
      }
    }

    // Pemicu: Button
    if (digitalRead(pin_Button) && !sistemTerpicu) {
      triggerSourcePakan = "MANUAL";
      durasiBuka = durasiBukaManual;
      bukaPakan(true);

      lastbukaPakan = millis();
      sistemTerpicu = true;
      Serial.println("Tombol fisik ditekan");
    }
  }

  vTaskDelay(pdMS_TO_TICKS(5)); // beri napas ke scheduler
}
