# Skånekoll

Ett kartspel om orter i Skåne, Sverige och världen, eller med egna frågor – öva själv som i Seterra eller tävla mot kompisar om vem som kommer närmast.

## Lägen

- **Hitta orten** – alla orter syns som prickar, klicka på rätt prick (som Seterra). Tre fel så blinkar rätt svar.
- **Gissa var** – tom karta, klicka där du tror att orten ligger. Poäng efter hur nära du kommer (max 1000 per runda).
- **Skapa rum / Gå med i rum** – 2–100 spelare på varsin mobil. Värden får en fyrbokstavskod (eller delar en länk), alla gissar samtidigt med tidsgräns och den som kommer närmast får mest poäng.
- **Samma enhet** – spelarna turas om på en och samma telefon/dator.
- **Egna quiz** – gör egna frågor där svaret är en plats på kartan (Skåne, Sverige, Europa eller världen). Spelas i ett rum, själv eller på samma enhet.

Den som skapar rummet kan vara **spelledare**: då gissar man inte själv utan bestämmer när svaren visas, t.ex. på en storskärm. Egna quiz sparas i webbläsaren och kan sparas undan som länk.

I ett rum kan värden välja **Lag**: spelarna går med i eller skapar lag, eller så slumpar värden. Det behövs minst två lag med minst två spelare i varje. Alla gissar själva och laget får snittet av medlemmarnas poäng, så att stora och små lag har samma chans.

Orter i Skåne: kommunhuvudorter (33), större orter (≥ 2 000 invånare) eller alla 165 orter i datan.
Orter i hela Sverige: stora städer (50), fler städer (130) eller centralorten i alla 290 kommuner.
Hela världen: kända städer (114), huvudstäder (195) eller allihop.

## Köra

Helt statisk sajt – inget bygge behövs. Öppna `index.html` via valfri webbserver, t.ex.

```sh
python3 -m http.server 8080
```

eller slå på **GitHub Pages** (Settings → Pages → Deploy from branch, rot-mappen).

Online-läget skickar meddelanden via en publik MQTT-server över WebSocket (EMQX, med HiveMQ och Mosquitto som reserv), så ingen egen server behövs och det fungerar även på mobilnät. Den som tappar anslutningen (t.ex. låser mobilen) släpps automatiskt in igen. Värdens spel sparas löpande i webbläsaren, så om sidan stängs av misstag kan man öppna den igen och trycka på **Fortsätt spelet**. För att testa mot en egen server: lägg till `?mqtt=ws://127.0.0.1:8888` i adressen.

## Filer

- `index.html`, `style.css`, `app.js` – själva appen
- `data.js` – Skånes gräns och alla orter (genererad från Natural Earth och GeoNames, se `vendor/LICENSES.md`)
- `data-sverige.js` – Sveriges gräns och kommunernas centralorter (samma källor)
- `data-varlden.js` – världens länder och USA:s delstater med namn, huvudstäder och kända städer (samma källor)
- `data-platser.js` – ortregister för sökningen i egna quiz, laddas bara när det behövs
- `vendor/` – Leaflet, MapLibre, MQTT.js och QR-kodsgeneratorn
