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
#define JARAK_KOSONG_CM 30.0
#define JARAK_PENUH_CM 3.0
#define Berat_Pakan_Button 400
#define WAKTU_TOTAL_DETIK 180
#define WAKTU_AWAL_DETIK 2
#define WAKTU_BUKA_DETIK 1
#define WAKTU_AKHIR_DETIK 10
#define GRAM_PER_BUKA 50
#define SERVO_MIN_SUDUT 15
#define SERVO_MAX_SUDUT 165
#define SERVO_DELTA_BUKA 90
#define SERVO_DEFAULT_TUTUP 15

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
  uint16_t berat; // sebelumnya: int durationSeconds
};

struct Pesan {
  char jenis;        // 'S' = data sensor, 'F' = feeding log
  uint16_t jarakMm;  // dipakai jenis 'S'
  uint16_t berat;    // sebelumnya: float durasi
  char src[12];      // dipakai jenis 'F' ("SCHEDULED" / "MANUAL")
};

struct PerintahPakan {
  uint16_t gram;
  char sumber[12];   // "SCHEDULED" / "MANUAL"
};

// ----------------------------
// Definisi Global Variabel
bool sensorTerhubung = true;
volatile uint16_t pakanJarak = 0;
String waktuTerakhirTerpicu = ""; // Mencegah pakan terpicu berulang di menit yang sama
String jsonJadwalLama = "";       // hanya diubah di setup() dan taskHttp
String deviceKey;

String waktuLokal;
int jumlahJadwal = 0;
JadwalPakan daftarJadwal[MAX_JADWAL];

volatile bool pakanSedangBerjalan = false;
uint16_t servoTutup = SERVO_DEFAULT_TUTUP;
bool servoCW = false; // true = Clockwise (+90), false = Counter-Clockwise (-90)

uint32_t lastloop = 0;
uint32_t lastbacaSensor = 0;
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
QueueHandle_t qPerintahPakan;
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
      out[n].berat = sch["portionGrams"] | 50; // TODO: sesuaikan nama key JSON dari backend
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
bool cariJadwalCocok(const String& waktu, uint16_t& beratGram) {
  bool cocok = false;
  if (xSemaphoreTake(jadwalMutex, pdMS_TO_TICKS(50)) == pdTRUE) {
    for (int i = 0; i < jumlahJadwal; i++) {
      if (daftarJadwal[i].feedingTime == waktu) {
        beratGram = daftarJadwal[i].berat;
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
uint16_t hitungSudutBuka() {
  int sudut = servoCW ? ((int)servoTutup - SERVO_DELTA_BUKA)
                      : ((int)servoTutup + SERVO_DELTA_BUKA);
  return (uint16_t)constrain(sudut, SERVO_MIN_SUDUT, SERVO_MAX_SUDUT);
}

void gerakkanServoSementara(uint16_t sudut) {
  sudut = constrain(sudut, SERVO_MIN_SUDUT, SERVO_MAX_SUDUT);
  servo.attach(pin_Servo, 500, 2400);
  servo.write(sudut);
  // delay(500);
  // servo.detach();
}

void inisiasiServo() {
  ESP32PWM::allocateTimer(0); // Timer 0 untuk servo
  servo.setPeriodHertz(50);
  gerakkanServoSementara(servoTutup);
  Serial.printf("Servo diinisiasi di %u° (%s -> buka %u°)\n",
                servoTutup, servoCW ? "CW" : "CCW", hitungSudutBuka());
}

// ----------------------------
// Fungsi Relay
void setRelay(bool state) { // state: HIGH/LOW
  Serial.printf("Relay berada pada posisi %d\n", state);
  digitalWrite(pin_IN1, state);
  digitalWrite(pin_IN2, state);
}

// ----------------------------
// Fungsi Sensor VL53L0X
void inisiasiSensor() {
  sensor.setTimeout(100);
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
  doc["durationSeconds"] = 10;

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

void antrikanFeedingLog(const char* src, uint16_t beratGram) {
  Pesan p = {};
  p.jenis = 'F';
  p.berat = beratGram;
  strncpy(p.src, src, sizeof(p.src) - 1);
  if (xQueueSend(qKirim, &p, 0) != pdTRUE) Serial.println("Antrian penuh, feeding log gagal diantrikan!");
}



// ----------------------------
// Inisiasi WiFi
void jalankanPortalAP() {
  WebServer server(80);
  WiFi.mode(WIFI_AP);
  WiFi.softAP("KIRA-Feeder-Setup", "");
  Serial.printf("IP Address: %s\n", WiFi.softAPIP().toString().c_str());

  unsigned long waktuMulaiAP = millis();

  server.on("/", HTTP_GET, [&]() {
String html = R"rawliteral(
<!DOCTYPE html><html><head>
<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>
<style>
body{font-family:sans-serif;max-width:400px;margin:auto;padding:16px;font-size:16px}
input,button{font-size:16px;padding:10px;box-sizing:border-box}
.f{width:100%;margin:4px 0 12px}
.r{display:flex;gap:8px;margin:6px 0}
.r>*{flex:1}
fieldset{margin:12px 0;padding:12px}
</style></head><body>
<h3>Setup KIRA Feeder</h3>
<form action='/save' method='POST'>
SSID WiFi:<input class='f' name='s' value='__SSID__' required>
Password WiFi:<input class='f' name='p' type='password' value='__PASS__'>
Server URL:<input class='f' name='u' value='__URL__' required>
X-Device-Key:<input class='f' name='k' type='password' placeholder='Kosongkan jika tidak berubah'>

<label><input type='checkbox' id='c' name='cfgServo' value='1' onchange='tog()'> Konfigurasi Posisi Servo</label>

<fieldset id='box' style='display:none'>
<legend>Servo (15° - 165°)</legend>
Posisi Tutup:
<div class='r'>
<input type='number' id='pos' name='sPos' min='15' max='165' value='__SPOS__' oninput='upd()'>
<button type='button' id='app' onclick='go()'>Apply</button>
</div>
<small id='st'></small><br><br>

Arah Buka:
<input type='hidden' id='dir' name='sDir' value='__SDIR__'>
<div class='r'>
<button type='button' id='cw' onclick="sd('cw')">CW (-90°)</button>
<button type='button' id='ccw' onclick="sd('ccw')">CCW (+90°)</button>
</div>
<small id='inf'></small>
</fieldset>

<button class='f' type='submit' id='sv'>Simpan & Restart</button>
</form>
<script>
const $=i=>document.getElementById(i);
let d='__SDIR__';
function tog(){
 let on=$('c').checked;
 $('box').style.display=on?'block':'none';
 $('pos').disabled=$('dir').disabled=!on;
 upd();
}
function sd(v){d=v;upd();}
function upd(){
 let p=parseInt($('pos').value,10),ok=!isNaN(p)&&p>=15&&p<=165;
 let c1=ok&&p-90>=15,c2=ok&&p+90<=165;
 $('app').disabled=!ok;$('cw').disabled=!c1;$('ccw').disabled=!c2;
 if(d=='cw'&&!c1)d='';
 if(d=='ccw'&&!c2)d='';
 $('dir').value=d;
 $('cw').textContent=(d=='cw'?'[✓] ':'')+'CW (-90°)';
 $('ccw').textContent=(d=='ccw'?'[✓] ':'')+'CCW (+90°)';
 $('inf').textContent=!ok?'Posisi harus 15° - 165°':(!c1&&!c2?'76° - 104° melebihi batas ±90°':(d=='cw'?'Tutup '+p+'° → Buka '+(p-90)+'°':(d=='ccw'?'Tutup '+p+'° → Buka '+(p+90)+'°':'Pilih arah buka servo')));
 $('sv').disabled=$('c').checked&&!(ok&&(d=='cw'||d=='ccw'));
}
function go(){
 $('st').textContent='Menggerakkan...';
 fetch('/servo?pos='+$('pos').value).then(r=>r.text()).then(t=>$('st').textContent=t).catch(()=>$('st').textContent='Gagal');
}
tog();
</script></body></html>
)rawliteral";

    html.replace("__SSID__", preferences.getString("ssid", ""));
    html.replace("__PASS__", preferences.getString("pass", ""));
    html.replace("__URL__", serverUrl);
    html.replace("__SPOS__", String(servoTutup));
    html.replace("__SDIR__", servoCW ? "cw" : "ccw");
    server.send(200, "text/html", html);
  });

  // Endpoint tombol Apply: gerakkan servo langsung tanpa restart
  server.on("/servo", HTTP_GET, [&]() {
    if (!server.hasArg("pos")) {
      server.send(400, "text/plain", "Parameter pos kosong");
      return;
    }
    int pos = server.arg("pos").toInt();
    if (pos < SERVO_MIN_SUDUT || pos > SERVO_MAX_SUDUT) {
      server.send(400, "text/plain", "Sudut harus 15° - 165°");
      return;
    }
    waktuMulaiAP = millis();
    gerakkanServoSementara((uint16_t)pos);
    server.send(200, "text/plain", "Servo di posisi " + String(pos) + "°");
  });

  // Simpan ke Preferences dan restart
  server.on("/save", HTTP_POST, [&]() {
    preferences.putString("ssid", server.arg("s"));
    preferences.putString("pass", server.arg("p"));
    String urlBaru = server.arg("u");
    urlBaru.trim();
    while (urlBaru.endsWith("/")) { urlBaru.remove(urlBaru.length() - 1); }
    preferences.putString("serverUrl", urlBaru);

    String keyBaru = server.arg("k");
    if (keyBaru.length() > 0) {
      preferences.putString("deviceKey", keyBaru);
    }

    if (server.arg("cfgServo") == "1") {
      int pos = server.arg("sPos").toInt();
      String dir = server.arg("sDir");
      bool validCW = (dir == "cw") && (pos <= SERVO_MAX_SUDUT) && (pos - SERVO_DELTA_BUKA >= SERVO_MIN_SUDUT);
      bool validCCW = (dir == "ccw") && (pos >= SERVO_MIN_SUDUT) && (pos + SERVO_DELTA_BUKA <= SERVO_MAX_SUDUT);
      if (validCW || validCCW) {
        preferences.putUShort("servoPos", (uint16_t)pos);
        preferences.putBool("servoCW", validCW);
      }
    }
    server.send(200, "text/html", "<h3>Tersimpan! ESP32 sedang restart...</h3>");
    delay(1500);
    ESP.restart();
  });

  server.begin();
  while (millis() - waktuMulaiAP < 300000) {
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

// Dipanggil dari loop() untuk mengirim perintah dengan aman
bool kirimPerintahPakan(uint16_t gram, const char* sumber) {
  if (pakanSedangBerjalan || gram < GRAM_PER_BUKA) return false;

  PerintahPakan perintah = {};
  perintah.gram = gram;
  strncpy(perintah.sumber, sumber, sizeof(perintah.sumber) - 1);

  // Set true SEBELUM xQueueSend agar loop() tidak mengirim dobel
  pakanSedangBerjalan = true;
  if (xQueueSend(qPerintahPakan, &perintah, 0) != pdTRUE) {
    pakanSedangBerjalan = false;
    return false;
  }
  return true;
}

void taskPakan(void*) {
  PerintahPakan perintah;

  for (;;) {
    if (xQueueReceive(qPerintahPakan, &perintah, portMAX_DELAY) == pdTRUE) {
      int jumlahBuka = perintah.gram / GRAM_PER_BUKA;
      if (jumlahBuka <= 0) {
        pakanSedangBerjalan = false;
        continue;
      }

      // Hitung jeda dalam milidetik (aman dari pembagian nol & angka negatif)
      uint32_t jedaMs = 0;
      if (jumlahBuka > 1) {
        int32_t sisaDetik = WAKTU_TOTAL_DETIK - WAKTU_AWAL_DETIK - WAKTU_AKHIR_DETIK - (jumlahBuka * WAKTU_BUKA_DETIK);
        if (sisaDetik <= 0) {
          jedaMs = 500; // batas aman agar servo tetap sempat menutup penuh
        } else {
          jedaMs = ((uint32_t)sisaDetik * 1000UL) / (jumlahBuka - 1);
        }
      }
      uint16_t sudutTutup = servoTutup;
      uint16_t sudutBuka = hitungSudutBuka();

      Serial.printf("🚀 Mulai pakan [%s]: %u g (%d kali buka, jeda %lu ms, servo %u°->%u°)\n",
                    perintah.sumber, perintah.gram, jumlahBuka, jedaMs, sudutTutup, sudutBuka);

      servo.attach(pin_Servo, 500, 2400);
      servo.write(sudutTutup);

      // 1. Nyalakan auger, tunggu awal 2 detik
      setRelay(LOW);
      vTaskDelay(pdMS_TO_TICKS(WAKTU_AWAL_DETIK * 1000UL));

      // 2. Siklus buka-tutup servo
      for (int i = 0; i < jumlahBuka; i++) {
        servo.write(sudutBuka);
        vTaskDelay(pdMS_TO_TICKS(WAKTU_BUKA_DETIK * 1000UL));

        servo.write(sudutTutup);
        // Hanya tunggu jeda jika BUKAN bukaan terakhir
        if (i < jumlahBuka - 1) {
          vTaskDelay(pdMS_TO_TICKS(jedaMs));
        }
      }

      // 3. Tunggu akhir 10 detik setelah bukaan terakhir, lalu matikan auger
      vTaskDelay(pdMS_TO_TICKS(WAKTU_AKHIR_DETIK * 1000UL));
      setRelay(HIGH);
      // servo.detach();

      // 4. Kirim feeding log ke taskHttp
      antrikanFeedingLog(perintah.sumber, perintah.gram);
      Serial.println("✅ Proses pakan selesai.");

      pakanSedangBerjalan = false;
    }
  }
}

// ----------------------------
void setup() {
  // Begin
  Serial.begin(115200);
  Wire.begin();

  // Objek FreeRTOS harus dibuat sebelum dipakai
  jadwalMutex = xSemaphoreCreateMutex();
  qKirim = xQueueCreate(QUEUE_PANJANG, sizeof(Pesan));
  qPerintahPakan = xQueueCreate(1, sizeof(PerintahPakan));

  // Inisiasi Pin (sebelum WiFi, karena inisiasiWifi() membaca tombol)
  pinMode(pinXSHUTSensor, OUTPUT);
  pinMode(pin_Button, INPUT_PULLDOWN);

  pinMode(pin_IN1, OUTPUT);
  pinMode(pin_IN2, OUTPUT);
  digitalWrite(pin_IN1, HIGH);
  digitalWrite(pin_IN2, HIGH);

  pinMode(pin_Servo, OUTPUT);
  digitalWrite(pin_Servo, LOW);

  // Inisiasi Preference
  preferences.begin("feeder", false);
  serverUrl = preferences.getString("serverUrl", "");
  deviceKey = preferences.getString("deviceKey", "");
  servoTutup = constrain(preferences.getUShort("servoPos", SERVO_DEFAULT_TUTUP), SERVO_MIN_SUDUT, SERVO_MAX_SUDUT);
  servoCW = preferences.getBool("servoCW", false);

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

  // Inisiasi Servo
  inisiasiServo();

  // Inisiasi WiFi
  inisiasiWifi();
  configTime(gmtOffset_sec, daylightOffset_sec, ntpServer);

  // Inisiasi Sensor VL53L0X
  inisiasiSensor();

  // Jalankan task HTTP di core 0 (loop() berjalan di core 1).
  // Stack besar (16 KB) karena TLS/HTTPS butuh banyak stack.
  xTaskCreatePinnedToCore(taskHttp, "http", 16384, NULL, 1, NULL, 0);
  xTaskCreatePinnedToCore(taskPakan, "pakan", 4096, NULL, 1, NULL, 1);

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

waktuLokal = getwaktuLokal();

    // Pemicu: Jadwal
    if (waktuLokal != "" && !pakanSedangBerjalan) {
      uint16_t beratJadwal = 0;

      if (cariJadwalCocok(waktuLokal, beratJadwal)) {
        if (waktuTerakhirTerpicu != waktuLokal) {
          if (kirimPerintahPakan(beratJadwal, "SCHEDULED")) {
            waktuTerakhirTerpicu = waktuLokal;
            Serial.printf("⏰ Pakan Otomatis Terpicu pada Jadwal [%s] (%u g)!\n", waktuLokal.c_str(), beratJadwal);
          }
        }
      } else {
        waktuTerakhirTerpicu = "";
      }
    }

    // Pemicu: Button
    if (digitalRead(pin_Button) == HIGH && !pakanSedangBerjalan) {
      if (kirimPerintahPakan(Berat_Pakan_Button, "MANUAL")) {
        Serial.println("Tombol fisik ditekan");
      }
    }
  }

  vTaskDelay(pdMS_TO_TICKS(5)); // beri napas ke scheduler
}
