# Slipstream: Kurzanleitung

Slipstream holt deine PC-Spiele auf den Fernseher. Die App steht neben Moonlight Plus, du kannst also jederzeit zurück. Nur ein
laufendes Spiel nimm nicht mit hinüber: Beende es in der einen App, und starte es in der anderen neu. Sonst hört es vielleicht nicht
auf den Controller.

**Bisher lief sie nur auf einem Prüfstand und noch auf keinem Fernseher.** Der erste Test bei dir zeigt, was noch angepasst werden
muss. Er steht unten in Abschnitt 7.

## 1. Installieren

1. Ist Moonlight Plus schon auf dem Fernseher, ist der Entwicklermodus an. Sonst: Apps → App-Einstellungen öffnen, auf der
   Fernbedienung 1 2 3 4 5 drücken (die Zahlen zeigt die Taste 123), den Entwicklermodus einschalten und die Adresse deines PCs
   eintragen. Danach die Einschalttaste halten, bis der Fernseher neu startet. Kurz drücken reicht nicht.
2. Am PC in Apps2Samsung die Datei `Slipstream-1.1.6.wgt` wählen und installieren. Der Knopf heißt „Eine Datei installieren…“, auf
   Englisch „Install a file…“ und in älteren Fassungen „Custom WGT File“.

**Update:** Nimm „Über installierte Version installieren“ (englisch „Install over installed version“), dann bleiben Einstellungen
und Kopplung. Fragt das Programm, ob es die installierte App entfernen darf, sag erst Nein: Dabei gehen beide verloren.

| Meldung | Was hilft |
|---|---|
| `[118, -12]`, `[118, -11]`, `[118012]` | Die App ist mit einem anderen Zertifikat installiert: am Fernseher löschen, neu installieren |
| dasselbe mit „Invalid format“, „not valid yet“ oder „expired“ | Der Fernseher braucht dabei Internet und die richtige Uhrzeit. Stimmt beides, erstelle ein neues Zertifikat |
| `[118, -22]` | Rest einer alten Installation: die App am Fernseher löschen |
| `[116]` | Kein Platz: andere Apps löschen |
| andere Meldung | fotografieren und mir schicken |

## 2. Zum ersten Mal starten

1. Die App sucht deinen PC. Wähle ihn aus, oder gib seine Adresse oder seinen Namen selbst ein. Steht er zweimal da, ist er mit
   Kabel und WLAN verbunden: Nimm die Adresse des Kabels. Du findest sie in Windows unter Netzwerk und Internet → Ethernet.
2. Sie zeigt vier Zahlen. Öffne am PC `https://localhost:47990`, klicke auf „PIN“, tippe sie ein und gib dem Fernseher einen Namen.
   Stehen dort mehrere Anfragen zur Auswahl, nimm die unterste.
3. Wähle mit links und rechts ein Spiel und drücke OK. Mit runter kommst du zu „PC ausschalten“, zu den Einstellungen und zu
   „Favorit“.

Danach merkt sich die App den PC. Ist er aus, weckt sie ihn. Dafür muss am PC Wake-on-LAN an sein. Gibt ihm der Router eine neue
Adresse, findet sie ihn wieder.

## 3. Spiele ordnen

- **Favorit:** Spiel wählen, runter, dann rechts auf „Favorit“ drücken. Favoriten tragen einen Stern und stehen vorn.
- **Ausblenden:** Einstellungen → Spiele → das Spiel wählen → „Ausgeblendet“. Dort holst du es auch zurück. Solange es am PC läuft,
  siehst du es trotzdem.
- **Reihenfolge:** an derselben Stelle. Zuletzt gespielte zuerst, von A bis Z oder wie in Sunshine.

## 4. Bild

Voreingestellt sind 4K, 60 Bilder pro Sekunde, 150 Mbit/s und HDR mit AV1 und 10 Bit. Für HDR muss auch der Bildschirm am PC auf HDR
stehen. Schalte am Fernseher den Spielemodus ein, wenn er es nicht von selbst tut.

- **HEVC** ist fast so gut wie AV1. Nimm es, falls AV1 am Fernseher Fehler zeigt. H.264 ist nur die Notlösung, ohne HDR und
  höchstens mit 1440p.
- **Schwaches WLAN:** Stelle zuerst die Datenmenge kleiner. Wird das Bild dabei unsauber, nimm dazu eine kleinere Auflösung.
- **Ein Netzwerkkabel am Fernseher** macht es meist schlechter, auch vom Repeater aus: Der Anschluss schafft nur 100 Mbit/s, gutes
  WLAN mit 5 GHz mehr.
- **Den PC entlastet** eine kleinere Auflösung hier kaum. Dafür muss das Spiel selbst kleiner rechnen, zum Beispiel mit DLSS
  „Performance“. Begrenze es außerdem auf 60 Bilder pro Sekunde, im Spiel selbst oder in seinem NVIDIA-Profil („Maximale
  Bildfrequenz“). Mehr Bilder schickt der PC nicht, sie kosten nur Strom.
- **Frame Generation** spart dem PC auch Arbeit, denn er erfindet damit einen Teil der Bilder. Dafür reagiert das Spiel träger, und
  vielleicht kommen nicht alle erfundenen Bilder am Fernseher an. Ruckelt es, oder stehen oben im Menü vor „Mbit/s“ nur etwa 30
  Bilder/s, schalte sie in diesem Spiel aus.
- **Ruckelt es?** Einzelne kleine Ruckler sind normal. Öffne gleich danach das Menü: Oben steht eine halbe Minute lang, woher der
  letzte kam. Fehlt diese Zeile, hat die App keinen bemerkt. Nach dem Spiel sagt sie, woran es meistens lag.
  - **„Bild fehlte schon am PC“:** Bei 60 Hz am PC laufen Spiel und Bildschirm oft nebeneinander her, und dann fällt immer wieder
    ein Bild aus. Stelle den Bildschirm am PC auf **120 Hz** und lass das Spiel auf 60 Bilder begrenzt, sonst arbeitet der PC
    doppelt so viel. Stellt ein Skript bei jedem Start 60 Hz ein, ändere es dort. Geht das nicht, schalte im Spiel **V-Sync** ein,
    und wieder aus, wenn es damit träge wird oder langsamer läuft. Hilft beides nicht, oder schafft das Spiel nur in schweren Szenen
    keine 60 Bilder, nimm weniger Details oder DLSS „Performance“.
  - **„Bild ging unterwegs verloren“** oder **„Bild kam zu spät an“:** Meist war das WLAN kurz gestört. Hilft eine kleinere
    Datenmenge, bietet dir die App sie nach dem Spiel an.
  - **„Fernseher ließ ein Bild aus“:** Meist kannst du dagegen nichts einstellen. Kommt es oft vor, hilft mir ein Foto vom Protokoll
    (Abschnitt 7).
  - **Gegenprobe:** Starte den Desktop und öffne am PC im Browser `testufo.com` im Vollbild. Gleitet die Figur dort eine Minute lang
    gleichmäßig, liegt es am Spiel und nicht am Stream.
- **Reagiert ein Spiel träge?** Am meisten erreichst du im Spiel selbst: Frame Generation und V-Sync aus, „NVIDIA Reflex“ auf „Ein“.
  Dazu kannst du im Menü unter „Bild und Ton“ die „Priorität beim Spielen“ auf „Schnelle Reaktion“ stellen. Die Bilder warten dann
  ein paar Tausendstel Sekunden kürzer, dafür ruckelt es in Schwenks öfter kurz. Das wirkt sofort. Fühlt es sich schlechter an, nimm
  wieder „Flüssige Bewegung“.
- Codec, Datenmenge und Auflösung kannst du auch im Spiel ändern: Menü → „Bild und Ton“, am Ende „Übernehmen“.

**Bildeinstellungen am Fernseher:** Stelle sie ein, während ein HDR-Spiel läuft (Einstellungen → Alle Einstellungen → Bild →
Experteneinstellungen). Hast du das für Moonlight Plus schon getan, schau nur kurz nach. Was der Spielemodus sperrt, lass so. Die
Namen können leicht abweichen.

| Einstellung | Für das Spielen |
|---|---|
| Bildmodus | Filmmaker oder Film, falls du wählen kannst |
| Schärfe | 0 |
| Kontrastverbesserer, Rauschunterdrückung | Aus |
| HDR-Dynamikkompression (HDR Tone Mapping) | Statisch |
| Spitzenhelligkeit | Hoch |
| Farbton | Warm2 |

**Energiesparen ausschalten,** sonst kann der Fernseher das Bild dunkler machen. Das steht woanders: Einstellungen → Alle
Einstellungen → Allgemein und Datenschutz → „Energie und Energiesparen“ (oder „Ein/Aus und Energiesparen“). Schalte dort
„Helligkeitsoptimierung“, „Energiesparlösung“ und „Bewegungsgesteuerte Beleuchtung“ aus.

**HDR einmal abstimmen:** So behalten helle Lampen, Wolken und Feuer mehr Einzelheiten. Was du dafür am PC schon für Moonlight Plus
eingestellt hast, gilt weiter.

1. Schalte am PC HDR ein und starte in Slipstream den Desktop.
2. Öffne dort die App „Windows HDR Calibration“ (kostenlos im Microsoft Store). Stelle ihre Muster nach dem Bild am Fernseher ein,
   nicht nach Zahlen.
3. Kommen weit mehr als 1.100 Nits heraus, nimm etwa 1.050. Heller wurde der S90C in Tests kaum.
4. Trage diesen Wert als größte Helligkeit in den HDR-Einstellungen deiner Spiele ein.

## 5. Ton

**Lass es bei Stereo und stelle die Soundbar auf „Surround“ oder „Game Pro“.** Dann spielen alle Lautsprecher. Auf „Standard“
bleiben die hinteren bei Stereo still.

| Wo | Einstellung | Wert |
|---|---|---|
| Fernseher, Ton | Tonausgabe | Soundbar über HDMI-eARC |
| Fernseher, Ton, Experteneinstellungen | HDMI-eARC-Modus | Auto |
| gleiche Stelle | Format des digitalen Audioausgangs | Auto |
| gleiche Stelle | Verzögerung des digitalen Audioausgangs | 0 |
| Soundbar | Sync | 0 |
| PC, Sound | Standardgerät | 16 oder 24 Bit, 48.000 Hz |

- **Knackt der Ton oder setzt er oft kurz aus?** Stelle unter Einstellungen → Erweitert „Reserve beim Ton“ auf 60 ms. Dann kommt er
  etwas später, übersteht aber kurze Störungen.
- **5.1 und 7.1** sind eingebaut. Besitzer ähnlicher Samsung-Fernseher berichten aber, dass ihr Gerät daraus Stereo macht und dabei
  Teile verloren gehen. Darum prüft die App das mit dir: Ein Lautsprecher nach dem anderen rauscht, und du sagst, was du hörst.
- **3D-Klang für Kopfhörer:** Stereo lassen und am PC beim Gerät „Steam Streaming Speakers“ den Raumklang einschalten. Für die
  Soundbar wieder aus.
- **Dolby Atmos** geht auf diesem Weg nicht: Der PC schickt fertige Kanäle und keine einzelnen Klänge. Dafür braucht es ein
  HDMI-Kabel vom PC zur Soundbar.

## 6. Im Spiel

| Drücken | Was passiert |
|---|---|
| SELECT + START eine Sekunde, oder „Zurück“ auf der Fernbedienung | Menü |
| SELECT + START + L1 + R1 | Stream verlassen, das Spiel bleibt am PC offen |
| SELECT + L1 + R1 + X (PlayStation: Quadrat), oder die gelbe Taste (Taste 123) | Zahlen im Bild, für zehn Sekunden |

- **Controller als Maus:** Menü → „Controller als Maus“ → „An“. Der linke Stick bewegt den Mauszeiger des PCs, der rechte scrollt. A
  klickt links, B rechts, X in der Mitte (PlayStation: Kreuz, Kreis, Quadrat). A halten und bewegen heißt ziehen. START eine Sekunde
  halten beendet es.
- **Maus und Tastatur** am Fernseher gehen auch. Klick einmal ins Bild, dann gehört die Maus dem PC. Solange ein
  PlayStation-Controller verbunden ist, geht nur die Tastatur: Sein Touchpad ist für den Fernseher auch eine Maus.
- **Verlässt du nur den Stream,** bleibt das Spiel offen. Die App minimiert es, damit der PC weniger arbeitet, und holt es beim
  Weiterspielen wieder nach vorn. Speichere vor dem ersten Mal, denn nicht jedes Spiel verträgt das. Bleibt danach der Desktop
  stehen: Menü → „Tasten senden“ → „Win + D“ oder „Alt + Tab“. Kommt ein Spiel nie richtig zurück, schalte unter Einstellungen →
  Erweitert „Spiel beim Verlassen minimieren“ aus.
- **PC ausschalten:** Hast du gerade ein Spiel beendet, steht die Auswahl schon darauf. Drück zweimal in Ruhe OK, denn schnelles
  Drücken zählt dort nicht. Zu den Spielen führt ein Druck nach oben. Mitten im Spiel geht es über das Menü. Lass den Fernseher an, bis
  wieder die Startseite da ist. 1,5 Minuten danach geht der PC aus. So lange hat er Zeit, seinen Bildschirm zurückzustellen. Soll er
  doch anbleiben, schließe am PC das schwarze Fenster.
- **„Spiel beenden“** schließt nur, was Sunshine selbst gestartet hat. Ein Spiel, das du über Steam oder auf dem Desktop geöffnet
  hast, läuft am PC weiter. Beende es darum vorher im Spiel selbst.
- **Besser trägst du in Sunshine gleich die Datei des Spiels ein:** Starte das Spiel wie immer, klicke es im Task-Manager mit der
  rechten Maustaste an und wähle „Dateipfad öffnen“. Klicke die Datei dort genauso an und wähle „Als Pfad kopieren“. Lege dann in
  Sunshine unter „Anwendungen“ einen neuen Eintrag an, und füge den Pfad mit seinen Anführungszeichen bei „Befehl“ ein. Stehen beim
  alten Eintrag „Befehlsvorbereitungen“, übernimm sie. Dann schließt die App das Spiel wirklich, und beendest du es im Spiel, kommt
  die Startseite von allein. Erfolge und Spielstände aus der Cloud können dabei fehlen. Startet das Spiel so nicht, bleib beim alten
  Eintrag.
- **Schaltest du nur den Fernseher aus,** läuft das Spiel am PC mit voller Last weiter. Schalte darum zuerst den PC aus und dann den
  Fernseher.
- Reißt das WLAN kurz ab, oder gehst du kurz zu einer anderen App, kommst du danach von selbst zurück ins Spiel. Ist der PC
  inzwischen aus, fragt Slipstream, bevor es ihn weckt.

**Den Controller anpassen:** Einstellungen → Steuerung, dann in der Liste auf deinen Controller drücken. In seiner Zeile siehst du
auch, welche Taste gerade ankommt.

- **Tasten umbelegen:** Wähle die Taste und dann, was sie im Spiel sein soll. Auf Wunsch tauschen beide den Platz. Zurück geht es,
  indem du bei einer von ihnen wieder sie selbst wählst.
- **Sticks einstellen:** wenn sich im Spiel etwas bewegt, ohne dass du den Stick berührst, oder wenn volle Kraft nicht ganz ankommt.
- **Auf Anfang:** macht beides rückgängig.

Das gilt nur in Spielen. In den Menüs und bei den Tastenkürzeln oben bleibt alles, wie es ist.

## 7. Der erste Test

Bitte in dieser Reihenfolge. Bei einem Fehler hilft mir ein Foto vom Protokoll: **Einstellungen → Diagnose → Protokoll zeigen**.
Nach Schritt 2 reicht meist ein Foto, nach Schritt 5 sind es zwei: Mit hoch blätterst du zurück. Klappt schon das Koppeln nicht,
führt auf der ersten Seite der Knopf **Diagnose** dorthin. Installieren, Koppeln und Schritt 1 gehen auch schon an einem Tag vorher.

1. **Einstellungen → Diagnose → „Fernseher prüfen“.** Drück vorher eine Taste am Controller. Warte, bis „Fertig“ dasteht, und
   fotografiere das Ergebnis.
2. **Sechs Minuten spielen.** Stell dabei nichts um, auch nicht die Lautstärke, und öffne kein Menü, das würde die Zahlen
   verfälschen. Stimmen Bild, Controller und Vibration? Kommt der Ton gleichzeitig mit dem Bild? Speichere danach, verlass über das
   Menü den Stream und fotografiere das Protokoll, auch wenn alles klappt. **Schick mir das Foto am besten gleich.** War etwas nicht
   gut, warte kurz auf Antwort: Manches behebt eine Einstellung noch am selben Abend. War alles gut, spiel einfach weiter.
3. **Spielemodus und HDR:** Geh zurück ins Spiel. Es war minimiert, darum siehst du vielleicht kurz den Desktop. Bleibt er stehen,
   hilft Abschnitt 6. Öffne jetzt die Bildeinstellungen des Fernsehers. Ist der Spielemodus an? Zeigt der Fernseher HDR an, und
   sehen dunkle und helle Stellen so aus, wie du sie von Moonlight Plus kennst? Stell dich dann im Spiel vor eine helle Lampe,
   öffne Menü → „Bild und Ton“ und drücke dreimal auf „Helligkeitsdaten für den Fernseher“. Ändert sich die Lampe, nimm den Wert,
   der dir am besten gefällt, und sag mir, welcher es ist. Sonst lass es bei „Keine“.
4. **Home-Taste:** Drück sie im Spiel und öffne die App nach fünf Sekunden wieder. Dann noch einmal, aber erst nach einer Minute.
   Bist du beide Male zurück im Spiel, mit Ton und Controller? Verlass in den nächsten Tagen auch jedes andere Spiel einmal über das
   Menü, und speichere vorher.
5. **Gut eine halbe Stunde spielen**, ohne dabei die Einstellungen des Fernsehers zu öffnen. Ruckelt es, öffne gleich das Menü und
   lies oben, woher es kam. Ganz zum Schluss drück in einem langsamen Schwenk dreimal die Lautstärke: Ruckelt es genau dann?
   Danach wieder das Protokoll fotografieren.
6. **Ausschalten und wecken:** Schalte den PC aus, einmal direkt nach dem Beenden eines Spiels und ein anderes Mal über das Menü aus
   dem Spiel heraus. Sieh nach zwei Minuten nach, ob er wirklich aus ist. Drücke danach in der App auf ein Spiel: Wacht er auf, und
   startet es von selbst?
7. **Lautsprecher-Test:** Einstellungen → Ton → 5.1 wählen. Lass danach die Startseite zehn Minuten stehen: Kommt der
   Bildschirmschoner des Fernsehers?
8. **Nur wenn du magst:**
   - **Ruht das Spiel wirklich?** Speichere. Drück dann Menü → „Tasten senden“ → „Win + D“ und danach „Strg + Umschalt + Esc“. Im
     Task-Manager zeigt die Spalte „GPU“, wie viel das minimierte Spiel noch arbeitet: Fast 0 % ist gut, bei mehr als 10 % sag mir
     Bescheid. Fehlt die Spalte, klick mit rechts auf einen der Spaltennamen. Zurück geht es mit Menü → „Controller als Maus“ und
     einem Klick auf das Spiel in der Taskleiste.
   - **Priorität vergleichen:** Das lohnt sich nur, wenn unter Einstellungen → „Letztes Spiel“ vor „gehalten“ mindestens 15 ms
     stehen. Schwenke im Spiel eine halbe Minute langsam an Laternen oder Hauskanten entlang, und ziele dann zehnmal schnell
     zwischen zwei Punkten hin und her. Stelle im Menü unter „Bild und Ton“ die „Priorität beim Spielen“ um, und mach dasselbe noch
     einmal. Nimm, was sich besser anfühlt. Merkst du keinen Unterschied, bleib bei „Flüssige Bewegung“.

Drück „Zurück“ auf der Fernbedienung immer nur kurz: Ein langer Druck beendet jede App.

Bleibt der Bildschirm schon beim Öffnen der App schwarz, warte 30 Sekunden. Beende sie dann mit einem langen Druck auf „Zurück“, und
öffne sie noch einmal. Klappt es jetzt, fotografiere das Protokoll. Sonst sag mir Bescheid.

Zeigt Schritt 2 kein Bild, oder stürzt die App ab: **erst das Protokoll fotografieren**, dann einmal HEVC probieren und noch einmal
fotografieren.

## 8. Wenn nach Monaten etwas nicht mehr geht

- **Bevor du Windows neu installierst:** Kopiere den Ordner Dokumente → Apps2Samsung → „Certificate backups“ auf einen USB-Stick.
  Fehlt der Ordner, hole dir zuerst eine neue Fassung von Apps2Samsung. Im neuen Windows holst du das Zertifikat daraus zurück: in
  Apps2Samsung unter Einstellungen → „Sicherung und Diagnose“ → „Zertifikat importieren…“ (englisch „Backup and diagnostics“ und
  „Import certificate…“). Nimm die neueste Datei, und kopple den PC danach einmal neu. Ohne dieses Zertifikat müsstest du Slipstream
  beim nächsten Update am Fernseher löschen, und dann sind auch Favoriten und Spielzeiten weg.
- **Der Controller reagiert mitten im Spiel nicht mehr, die Fernbedienung aber schon:** Schalte ihn aus und wieder ein. Halte dafür
  die PS- oder Xbox-Taste etwa zehn Sekunden, und drück sie danach kurz. Hilft das nicht, halte die Einschalttaste der
  Fernbedienung, bis der Fernseher neu startet. Das Spiel läuft am PC weiter.
- **Der Controller geht in der App, aber in einem laufenden Spiel nicht:** Hast du es vorher in Moonlight Plus gespielt und nicht
  beendet? Dann beende es, und starte es in Slipstream neu.
- **Der Controller geht in der App, aber in keinem Spiel:** Dem PC fehlt der Treiber für virtuelle Controller, ViGEmBus. Er ist
  kostenlos. Neue Fassungen von Sunshine bringen ihn nicht mehr mit, nennen ihn aber auf ihrer Startseite. Der andere Treiber dort
  kostet Geld, und du brauchst ihn nicht.
- **Nach einem Update des Fernsehers öffnet sich die App nicht mehr:** Ziehe eine Minute lang seinen Stecker. Hilft das nicht, ist
  vielleicht der Entwicklermodus aus. Schalte ihn wie in Abschnitt 1 wieder ein, und installiere die App noch einmal darüber. Öffnet
  sie sich, und es geht trotzdem nicht, schick mir ein Foto vom Protokoll.
- **Windows will nach dem Einschalten auf einmal eine PIN:** Vorher kann Sunshine kein Spiel starten. Die App bietet dann „Zum
  Desktop“ an, und dort meldest du dich vom Sofa aus an: Menü → „Tasten senden“ → Enter, danach Menü → „Text eingeben“ → PIN →
  „Senden und Enter“. Danach verlässt du den Stream und startest das Spiel. Startet auch der Desktop nicht, melde dich einmal am PC
  selbst an, und sag mir Bescheid.
