# Skånekoll

Ett kartspel om orter i Skåne och hela Sverige – öva själv som i Seterra eller tävla mot kompisar om vem som kommer närmast.

## Lägen

- **Hitta orten** – alla orter syns som prickar, klicka på rätt prick (som Seterra). Tre fel så blinkar rätt svar.
- **Gissa var** – tom karta, klicka där du tror att orten ligger. Poäng efter hur nära du kommer (max 1000 per runda).
- **Skapa rum / Gå med i rum** – 2–100 spelare på varsin mobil. Värden får en fyrbokstavskod (eller delar en länk), alla gissar samtidigt med tidsgräns och den som kommer närmast får mest poäng.
- **Samma enhet** – spelarna turas om på en och samma telefon/dator.

I ett rum kan värden välja **Lag**: spelarna går med i eller skapar lag, eller så slumpar värden. Det behövs minst två lag med minst två spelare i varje. Alla gissar själva och laget får snittet av medlemmarnas poäng, så att stora och små lag har samma chans.

Orter i Skåne: kommunhuvudorter (33), större orter (≥ 2 000 invånare) eller alla 165 orter i datan.
Orter i hela Sverige: stora städer (50), fler städer (130) eller centralorten i alla 290 kommuner.

## Köra

Helt statisk sajt – inget bygge behövs. Öppna `index.html` via valfri webbserver, t.ex.

```sh
python3 -m http.server 8080
```

eller slå på **GitHub Pages** (Settings → Pages → Deploy from branch, rot-mappen).

Online-läget skickar meddelanden via en publik MQTT-server över WebSocket (EMQX, med HiveMQ och Mosquitto som reserv), så ingen egen server behövs och det fungerar även på mobilnät. Den som tappar anslutningen (t.ex. låser mobilen) släpps automatiskt in igen. För att testa mot en egen server: lägg till `?mqtt=ws://127.0.0.1:8888` i adressen.

## Filer

- `index.html`, `style.css`, `app.js` – själva appen
- `data.js` – Skånes gräns och alla orter (genererad från Natural Earth och GeoNames, se `vendor/LICENSES.md`)
- `data-sverige.js` – Sveriges gräns, grannländerna och kommunernas centralorter (samma källor)
- `vendor/` – Leaflet, MapLibre och MQTT.js
