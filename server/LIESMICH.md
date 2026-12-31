# Depot-Server für den Raspberry Pi

Kleiner Dienst (Node.js, ohne Zusatzpakete), der auf dem Pi zu Hause läuft:

1. liefert die Apps aus (`/`, `/anspar/`, `/trading/`, `/entnahme/`), sonst nichts aus dem Repository,
2. speichert die Daten-Dateien von Ansparphase und Trading als normale JSON-Dateien (`/srv/depot/daten/`),
3. fragt Parqet ab, **nur wenn du es in einer App bestätigst** (kein Zeitplan, nur Lesezugriff).

Erreichbar nur über Tailscale (HTTPS, nur deine eigenen Geräte). Der Dienst selbst lauscht nur auf `127.0.0.1:8080`.
Die Entnahme-App bleibt davon unabhängig: Sie wird hier nur mit ausgeliefert und funktioniert weiter als einzelne Datei.

## Einrichten

Auf einem frischen Raspberry Pi OS Lite (64-bit):

```
curl -fsSL https://raw.githubusercontent.com/emerke-git/depot-apps/main/server/installieren.sh | sudo bash
```

Das Skript installiert Node.js und Tailscale, legt Benutzer `depot` und Datenordner an, richtet `tailscale serve` (HTTPS) ein
und startet den Dienst. Am Ende zeigt es die Adresse der Apps und die **Callback-Adresse für den Parqet-Client**.
Danach in `/etc/depot/konfig.json` die Parqet-Client-ID und die Trading-Depot-ID eintragen und `sudo systemctl restart depot`.
Einmalig auf der Pi-Seite `https://<pi>.<tailnet>.ts.net/pi/` bei Parqet anmelden.

Aktualisieren: `sudo /opt/depot-apps/server/aktualisieren.sh`

**Ein Schreiber pro Datei:** Die Daten-Datei schreibt nur die App. Die Holdings-Excel schreiben nur die geplanten Aufgaben (in die Projektdateien); auf den Pi kommt sie nur per Upload aus der App. Den Parqet-Bestand schreibt nur der Pi. Zusammengeführt wird nur in der Anzeige.

**Tageskopien:** Vor dem ersten Speichern eines Tages legt der Pi den bisherigen Stand jeder Daten-Datei und Excel unter `kopien/` ab und behält 14 Tage. Wiederherstellen geht auf der Pi-Seite `/pi/`; der aktuelle Stand wird dabei vorher als „vor dem Wiederherstellen“ gesichert. Offene Apps melden danach beim nächsten Speichern einen Konflikt und laden neu.

## Konfiguration (`/etc/depot/konfig.json`)

| Feld | Bedeutung |
|---|---|
| `adresse` | `https://<pi>.<tailnet>.ts.net` (setzt das Installationsskript) |
| `parqet.clientId` | Client-ID deines Parqet-Clients |
| `trading.depot` | Parqet-ID des Depots „Trade Republic neu“ |
| `anspar.depots` | Liste von Depot-IDs oder `null` für alle |
| `zeitzone` | für den Stichtag, Standard `Europe/Berlin` |

## Schnittstelle

Schreibende Aufrufe (PUT, POST) nimmt der Server nur von der eigenen Adresse an (Origin-Prüfung).

| Aufruf | Antwort |
|---|---|
| `GET /api/status` | `{ ok, version, parqet: { angemeldet, erneuerbar, clientId } }` |
| `GET /api/daten/{anspar,trading,finanzplan}` | Daten-Datei, Kopfzeile `ETag`; 404 wenn noch keine |
| `PUT /api/daten/{anspar,trading,finanzplan}` | Speichern. `If-Match: <ETag>` nötig, sobald es die Datei gibt. Abweichung → 409 mit aktuellem `ETag` |
| `GET /api/excel/{anspar,trading}` | Holdings-Excel als Datei (xlsx), Kopfzeile `ETag`; 404 wenn noch keine |
| `PUT /api/excel/{anspar,trading}` | Excel hochladen (rohe .xlsx, bis 10 MB), `If-Match` wie bei den Daten, 409 mit aktuellem `ETag` |
| `GET /api/trading/bestand` | `{ stand, abgerufen, aktivitaeten[], positionen[], abruf: { ok, zeit, fehler, laeuft } }` |
| `POST /api/trading/abruf[?voll=1]` | Parqet abfragen (inkrementell, `voll=1` = alles neu). 409 läuft schon, 429 weniger als 1 Minute seit dem letzten |
| `GET /api/anspar/bestand`, `POST /api/anspar/abruf[?voll=1]` | wie Trading |
| `/pi/` | Pi-Seite: Parqet anmelden und trennen, Tageskopien wiederherstellen, Knopf „Herunterfahren“ (`/parqet/` führt auch dorthin) |
| `POST /pi/herunterfahren` | Pi sauber ausschalten (danach ca. 20 s warten, dann Strom aus, z. B. WLAN-Steckdose). Erlaubt über eine polkit-Regel, die das Installationsskript anlegt |

Bei einem Fehler bleibt immer der letzte erfolgreiche Stand erhalten; `abruf.fehler = "anmeldung"` heißt: auf der Pi-Seite `/pi/` neu anmelden.

**Trading** (Aufbau wie `Trading_Bestand.xlsx`):
`aktivitaeten: [{ datum, typ, isin, name, spitzname, stueck, kurs, betrag, gebuehr, steuer, gewinnParqet, id }]`,
`positionen: [{ isin, name, spitzname, stueck, kurs, wert, einstandParqet, kursdatum }]` (nur nicht verkaufte).

**Ansparphase** (Rohdaten aller Depots, die App ordnet über ihre ISIN-Listen zu):
`positionen: [{ isin, name, depot, stueck, kurs, wertEur, imDepotSeit, dividenden12mBrutto }]`,
`aktivitaeten: [{ datum, depot, isin, typ, betragEur, stueck }]` (buy, sell, dividend, transfer_in, transfer_out).

## Parqet-Quellen

Geprüft gegen die OpenAPI-Beschreibung von Parqet Connect (developer.parqet.com, Stand 18.12.2026):
Aktivitäten aus `GET /portfolios/{id}/activities` (seitenweise über `cursor`, gefiltert nach `activityType` und `assetType`),
Positionen mit Stückzahl und Werten aus `POST /performance` (`holdings[].position`, auch verkaufte), Depots aus `GET /portfolios`.
`name` ist der offizielle Wertpapiername aus Parqet (bei Custom-Werten ohne Namen der Spitzname), `spitzname` der eigene Nickname.
Werte ohne ISIN (Custom) tragen statt der ISIN die Parqet-Holding-ID, in Aktivitäten und Positionen gleich.

## Test

```
node --test server/test/
```
Läuft gegen nachgebaute Parqet-Antworten, ohne Netz.
