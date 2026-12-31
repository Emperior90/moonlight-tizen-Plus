# Slipstream: Kurzanleitung

Slipstream holt deine PC-Spiele auf den Fernseher. Die App steht neben Moonlight Plus und teilt nichts mit ihr. Du kannst also
jederzeit zurück. Nur ein laufendes Spiel nimm nicht mit hinüber: Beende es in der einen App, und starte es in der anderen neu. Sonst
bleibt am PC der Controller der ersten App angemeldet, und manche Spiele hören nur auf ihn.

**Bisher lief sie nur auf einem Prüfstand und noch auf keinem Fernseher.** Der erste Test bei dir zeigt, was noch angepasst
werden muss. Er steht unten in Abschnitt 7.

## 1. Installieren

1. Ist Moonlight Plus schon auf dem Fernseher, ist der Entwicklermodus an. Sonst: Apps → App-Einstellungen öffnen, auf der
   Fernbedienung 1 2 3 4 5 drücken (die Zahlen zeigt die Taste 123), den Entwicklermodus einschalten und die Adresse deines PCs
   eintragen. Danach die Einschalttaste halten, bis der Fernseher neu startet. Kurz drücken reicht nicht.
2. Am PC in Apps2Samsung die Datei `Slipstream-1.1.5.wgt` wählen und installieren. Der Knopf heißt „Eine Datei installieren…“, auf
   Englisch „Install a file…“ und in älteren Fassungen „Custom WGT File“.
3. Hast du die App schon unter ihrem ersten Namen „Mondschein“ installiert, lösche diese am Fernseher. Für ihn sind das zwei
   verschiedene Apps. Kopple den PC in Slipstream neu.

**Update:** Nimm „Über installierte Version installieren“ (englisch „Install over installed version“), dann bleiben Einstellungen
und Kopplung. Fragt das Programm, ob es die installierte App entfernen darf, sag erst Nein: Dabei gehen beide verloren.

**Öffnet sich die App nach einem Update des Fernsehers nicht mehr,** ist vielleicht der Entwicklermodus aus. Schalte ihn wie in
Schritt 1 wieder ein, und installiere die App noch einmal darüber.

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

Voreingestellt sind 4K, 60 Bilder pro Sekunde, 150 Mbit/s und HDR mit AV1 und 10 Bit. Für HDR muss auch der Bildschirm am PC auf
HDR stehen. Schalte am Fernseher den Spielemodus ein, wenn er es nicht von selbst tut.

- **HEVC** ist fast so gut wie AV1. Nimm es, falls AV1 am Fernseher Fehler zeigt.
- **H.264** kann kein HDR und keine 10 Bit, und bei 60 Bildern geht es nur bis 1440p. Es ist die Notlösung.
- **Schwaches WLAN:** Stelle zuerst die Datenmenge kleiner, von 200 bis 5 Mbit/s ist alles da. Wird das Bild dabei unsauber, nimm
  dazu eine kleinere Auflösung: 1800p, 1440p, 1080p, 720p oder 480p.
- **Ein Netzwerkkabel am Fernseher** macht es meist schlechter, auch vom Repeater aus: Der Anschluss schafft nur 100 Mbit/s, gutes
  WLAN mit 5 GHz mehr. Willst du es trotzdem versuchen, fang mit 20 Mbit/s an, und geh in kleinen Schritten höher: An einem älteren
  Samsung blieb das Bild mit Kabel schon ab 30 Mbit/s schwarz.
- **Den PC entlastet** eine kleinere Auflösung hier kaum. Dafür muss das Spiel selbst kleiner rechnen, zum Beispiel mit DLSS
  „Performance“. Begrenze es außerdem auf 60 Bilder pro Sekunde, im Spiel selbst oder in seinem NVIDIA-Profil („Maximale
  Bildfrequenz“). Mehr Bilder schickt der PC nicht, sie kosten nur Strom.
- **Ruckelt es?** Einzelne kleine Ruckler sind normal. Öffne gleich danach das Menü: Oben steht eine halbe Minute lang, woher der
  letzte kam. Fehlt diese Zeile, hat die App keinen bemerkt. Nach dem Spiel sagt sie, woran es meistens lag.
  - **„Bild fehlte schon am PC“:** Bei 60 Hz am PC laufen Spiel und Bildschirm oft nebeneinander her, und dann fällt immer wieder ein
    Bild aus. Stelle den Bildschirm am PC auf **120 Hz** und lass das Spiel auf 60 Bilder begrenzt. Ohne diese Grenze arbeitet der PC
    doppelt so viel. Stellt ein Skript bei jedem Start 60 Hz ein, ändere es dort. Geht das nicht, schalte im Spiel **V-Sync** ein, und
    wieder aus, wenn es damit träge wird oder langsamer läuft. Hilft beides nicht, oder schafft das Spiel nur in schweren Szenen
    keine 60 Bilder, nimm weniger Details oder DLSS „Performance“.
  - **„Bild ging unterwegs verloren“** oder **„Bild kam zu spät an“:** Meist war das WLAN kurz gestört. Passiert das oft und
    hilft eine kleinere Datenmenge, bietet dir die App sie nach dem Spiel an.
  - **„Fernseher ließ ein Bild aus“:** Meist kannst du dagegen nichts einstellen. Sind die „Zahlen im Bild“ an, schalte sie aus. Kommt
    es oft vor, hilft mir ein Foto vom Protokoll (Abschnitt 7).
  - **Gegenprobe:** Starte den Desktop und öffne am PC im Browser `testufo.com` im Vollbild. Gleitet die Figur dort eine Minute lang
    gleichmäßig, liegt es am Spiel und nicht am Stream.
- **Reagiert ein Spiel träge?** Damit es nicht ruckelt, hält die App jedes Bild kurz zurück, meist 10 bis 30 Tausendstel Sekunden.
  Stört dich das, stelle unter Einstellungen → Erweitert die „Priorität beim Spielen“ auf „Schnelle Reaktion“. Die Bilder warten
  dann ein paar Tausendstel Sekunden kürzer. Dafür ruckelt es in Schwenks öfter kurz. Fühlt sich das schlechter an, stelle sie
  zurück auf „Flüssige Bewegung“.
- **90 oder 120 Bilder:** Vermutlich zeigt der Fernseher aus einer App nur 60 verschiedene Bilder pro Sekunde, sicher ist das
  nicht. Zum Ausprobieren muss auch der Bildschirm am PC auf 120 Hz stehen. Danach steht unter Einstellungen → „Letztes Spiel“, wie
  viele Bilder der Fernseher ausgelassen hat. Ist es etwa die Hälfte, bleib bei 60, das spart dem PC Arbeit. Bei 90 ruckelt es immer
  leicht.
- **Voller Farbbereich:** bringt etwas feinere Abstufungen, wenn der Fernseher ihn versteht. Ob deiner das tut, zeigt erst der
  Versuch, und bei 10 Bit sieht man den Unterschied kaum. Werden dunkle Stellen schwarz oder das Bild blass, schalte ihn wieder aus.
- Bis auf die „Priorität beim Spielen“ kannst du das alles auch im Spiel ändern: Menü → „Bild und Ton“, am Ende „Übernehmen“. Das
  Bild ist dabei kurz weg, das Spiel läuft weiter. Spielst du danach noch mindestens eine Minute, zeigt „Letztes Spiel“ nur die Zahlen
  seit dem Umstellen.

**Bildeinstellungen am Fernseher:** Stelle sie ein, während ein HDR-Spiel läuft (Einstellungen → Alle Einstellungen → Bild →
Experteneinstellungen). Hast du das für Moonlight Plus schon getan, schau nur kurz nach. Was der Spielemodus sperrt, lass so. Die
Namen können leicht abweichen.

| Einstellung | Für das Spielen |
|---|---|
| Bildmodus | Filmmaker oder Film, falls du wählen kannst |
| Schärfe | 0 |
| Kontrastverbesserer, Rauschunterdrückung, Energiesparen | Aus |
| HDR-Dynamikkompression (HDR Tone Mapping) | Statisch |
| Spitzenhelligkeit | Hoch |
| Farbton | Warm2 |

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
  Stelle die Soundbar dafür auf „Standard“ und Q-Symphony aus.
- **Raumklang in Stereo** versteckt die hinteren Kanäle im Stereoton. Die Soundbar kann sie im Modus „Surround“ wieder
  herausholen. Ob deine das tut, zeigt derselbe Test.
- **3D-Klang für Kopfhörer:** Stereo lassen und am PC beim Gerät „Steam Streaming Speakers“ den Raumklang einschalten. Für die
  Soundbar wieder aus.
- **Dolby Atmos** geht auf diesem Weg nicht: Der PC schickt fertige Kanäle und keine einzelnen Klänge. Dafür braucht es ein
  HDMI-Kabel vom PC zur Soundbar.

## 6. Im Spiel

| Drücken | Was passiert |
|---|---|
| SELECT + START eine Sekunde, oder „Zurück“ auf der Fernbedienung | Menü |
| SELECT + START + L1 + R1 | Stream verlassen, das Spiel läuft weiter |
| SELECT + L1 + R1 + X (PlayStation: Quadrat), oder die gelbe Taste (Taste 123) | Zahlen im Bild |

- **Controller als Maus:** Menü → „Controller als Maus“ → „An“. Der linke Stick bewegt den Mauszeiger des PCs, der rechte scrollt. A
  klickt links, B rechts, X in der Mitte (PlayStation: Kreuz, Kreis, Quadrat). A halten und bewegen heißt ziehen. START eine Sekunde
  halten beendet es.
- **Maus und Tastatur** am Fernseher gehen auch. Klick einmal ins Bild, dann gehört die Maus dem PC. Solange ein
  PlayStation-Controller verbunden ist, geht nur die Tastatur: Sein Touchpad ist für den Fernseher auch eine Maus.
- Über das Menü schaltest du auch den PC aus: Dorthin führt ein Druck nach oben. Lass den Fernseher dabei an, bis wieder die Startseite
  da ist. Das Spiel endet zuerst, und nach 1,5 Minuten geht der PC aus. So lange hat er Zeit, seinen Bildschirm zurückzustellen. Soll
  er doch anbleiben, schließe am PC das schwarze Fenster.
- **„Spiel beenden“** schließt nur, was Sunshine selbst gestartet hat. Ein Spiel, das du über Steam oder auf dem Desktop geöffnet hast,
  läuft am PC weiter. Beende es darum vorher im Spiel selbst.
- **Besser trägst du in Sunshine gleich die Datei des Spiels ein:** Starte das Spiel wie immer, klicke es im Task-Manager mit der
  rechten Maustaste an und wähle „Dateipfad öffnen“. Klicke die Datei dort genauso an und wähle „Als Pfad kopieren“. Lege dann in
  Sunshine unter „Anwendungen“ einen neuen Eintrag an, und füge den Pfad mit seinen Anführungszeichen bei „Befehl“ ein. Stehen
  beim alten Eintrag „Befehlsvorbereitungen“, übernimm sie. Über den neuen Eintrag schließt die App das Spiel wirklich, und
  beendest du es im Spiel, kommt die Startseite von allein. Erfolge und Spielstände aus der Cloud des Shops können dabei fehlen.
  Startet das Spiel so nicht, bleib beim alten.
- **Schaltest du nur den Fernseher aus**, läuft das Spiel am PC mit voller Last weiter. Schalte darum am Ende des Abends zuerst über
  das Menü den PC aus und dann den Fernseher.
- Reißt das WLAN kurz ab, verbindet sich die App von selbst wieder.
- Gehst du kurz zu einer anderen App, bringt dich Slipstream danach zurück ins Spiel. Ist der PC inzwischen aus, fragt es, bevor es
  ihn weckt.

**Den Controller anpassen:** Einstellungen → Steuerung, dann in der Liste auf deinen Controller drücken. In seiner Zeile siehst du
auch, welche Taste gerade ankommt.

- **Tasten umbelegen:** Wähle die Taste und dann, was sie im Spiel sein soll. Auf Wunsch tauschen beide den Platz. Zurück geht es,
  indem du bei einer von ihnen wieder sie selbst wählst.
- **Sticks einstellen:** wenn sich im Spiel etwas bewegt, ohne dass du den Stick berührst, oder wenn volle Kraft nicht ganz ankommt.
- **Auf Anfang:** macht beides rückgängig.

Das gilt nur in Spielen. In den Menüs und bei den Tastenkürzeln oben bleibt alles, wie es ist.

## 7. Der erste Test

Bitte in dieser Reihenfolge. Bei einem Fehler hilft mir ein Foto von **Einstellungen → Diagnose → Protokoll zeigen**. Mit hoch und
runter blätterst du darin, und nach einem Spiel braucht es meistens zwei Fotos. Klappt schon das Koppeln nicht, führt auf der ersten
Seite der Knopf **Diagnose** dorthin. Installieren, Koppeln und Schritt 1 gehen auch schon an einem Tag vorher.

1. **Einstellungen → Diagnose → „Fernseher prüfen“.** Drück vorher eine Taste am Controller. Warte, bis „Fertig“ dasteht, und
   fotografiere das Ergebnis.
2. **Fünf Minuten spielen.** Stell dabei nichts um, auch nicht die Lautstärke, und öffne kein Menü, auch keins vom Fernseher: Es
   würde die Zahlen verfälschen. Stimmen Bild, Controller und Vibration? Kommt der Ton gleichzeitig mit dem Bild? Fotografiere
   danach **Einstellungen → Letztes Spiel** und das Protokoll, auch wenn alles klappt. **Schick mir diese Fotos am besten gleich.**
   War etwas nicht gut, warte kurz auf Antwort: Manches behebt eine Einstellung noch am selben Abend. War alles gut, spiel einfach
   weiter.
3. **Spielemodus und HDR:** Geh zurück ins Spiel und öffne jetzt die Bildeinstellungen des Fernsehers. Ist der Spielemodus an? Zeigt
   der Fernseher HDR an, und sehen dunkle und helle Stellen so aus, wie du sie von Moonlight Plus kennst? Willst du direkt
   vergleichen, beende das Spiel hier und starte es dort neu. Stell dich dann in Slipstream im Spiel vor eine helle Lampe, öffne
   Menü → „Bild und Ton“ und drücke dreimal auf „Helligkeitsdaten für den Fernseher“. Ändert sich die Lampe, nimm den Wert, der dir
   am besten gefällt, und sag mir, welcher es ist. Sonst lass es bei „Keine“.
4. **Home-Taste:** Drück sie im Spiel und öffne die App nach fünf Sekunden wieder. Dann noch einmal, aber erst nach einer Minute. Bist
   du beide Male zurück im Spiel?
5. **Eine halbe Stunde spielen**, ohne dabei die Einstellungen des Fernsehers zu öffnen. Ruckelt es, öffne gleich das Menü und lies oben,
   woher es kam. Ganz zum Schluss drück in einem langsamen Schwenk dreimal die Lautstärke: Ruckelt es genau dann? Danach wieder
   „Letztes Spiel“ und das Protokoll fotografieren. Beides zusammen verrät, ob und warum der Fernseher Bilder auslässt.
6. **Ausschalten und wecken:** Schalte den PC über das Menü aus, einmal aus The Witcher 3 und einmal aus Cyberpunk heraus. Sieh nach
   zwei Minuten nach, ob er wirklich aus ist. Drücke danach in der App auf ein Spiel: Wacht er auf, und startet es von selbst?
7. **Lautsprecher-Test:** Einstellungen → Ton → 5.1 wählen. Lass danach die Startseite zehn Minuten stehen: Kommt der
   Bildschirmschoner des Fernsehers?
8. **Nur wenn du magst, vergleiche die Priorität:** Lade einen Spielstand mit Laternen oder Hauskanten. Schwenke eine halbe Minute
   langsam daran entlang, und ziele dann zehnmal schnell zwischen zwei Punkten hin und her. Verlass den Stream, stelle unter
   Einstellungen → Erweitert „Schnelle Reaktion“ ein, und mach mit demselben Spielstand noch einmal dasselbe. Am sichersten
   vergleichst du danach noch einmal andersherum. Nimm, was sich besser anfühlt. Merkst du keinen Unterschied, stelle zurück auf
   „Flüssige Bewegung“.

Drück „Zurück“ auf der Fernbedienung immer nur kurz: Ein langer Druck beendet jede App.

Bleibt der Bildschirm schon beim Öffnen der App schwarz, warte 30 Sekunden. Beende sie dann mit einem langen Druck auf „Zurück“, und
öffne sie noch einmal. Klappt es jetzt, fotografiere das Protokoll. Sonst sag mir Bescheid.

Zeigt Schritt 2 kein Bild, oder stürzt die App ab: **erst das Protokoll fotografieren**, dann einmal HEVC probieren und noch einmal
fotografieren.

## 8. Wenn nach Monaten etwas nicht mehr geht

- **Bevor du Windows neu installierst:** Kopiere den Ordner Dokumente → Apps2Samsung → „Certificate backups“ auf einen USB-Stick.
  Fehlt der Ordner, hole dir zuerst eine neue Fassung von Apps2Samsung. Im neuen Windows holst du das Zertifikat daraus zurück: in
  Apps2Samsung unter Einstellungen → „Sicherung und Diagnose“ → „Zertifikat importieren…“ (englisch „Backup and diagnostics“ und
  „Import certificate…“). Nimm die neueste Datei, und kopple den PC danach einmal neu. Favoriten und Spielzeiten kommen von selbst
  mit. Ohne dieses Zertifikat müsstest du Slipstream beim nächsten Update am Fernseher löschen, und dann ist alles weg.
- **Der Controller reagiert mitten im Spiel nicht mehr, die Fernbedienung aber schon:** Schalte ihn aus und wieder ein. Halte dafür
  die PS- oder Xbox-Taste etwa zehn Sekunden, und drück sie danach kurz. Hilft das nicht, halte die Einschalttaste der Fernbedienung,
  bis der Fernseher neu startet. Das Spiel läuft am PC weiter.
- **Der Controller geht in der App, aber in einem laufenden Spiel nicht:** Hast du es vorher in Moonlight Plus gespielt und nicht
  beendet? Dann beende es, und starte es in Slipstream neu.
- **Der Controller geht in der App, aber in keinem Spiel:** Dem PC fehlt der Treiber für virtuelle Controller, ViGEmBus. Er ist
  kostenlos. Neue Fassungen von Sunshine bringen ihn nicht mehr mit, nennen ihn aber auf ihrer Startseite. Der andere Treiber dort
  kostet Geld, und du brauchst ihn nicht.
- **Nach einem Update des Fernsehers geht gar nichts mehr:** Ziehe eine Minute lang seinen Stecker. Öffnet sich danach nur
  Slipstream nicht, ist vielleicht der Entwicklermodus aus: Abschnitt 1, unter „Update“. Öffnet es sich, und es geht trotzdem
  nicht, schick mir ein Foto vom Protokoll.
- **Windows will nach dem Einschalten auf einmal eine PIN:** Vorher kann Sunshine kein Spiel starten. Die App bietet dann „Zum Desktop“
  an, und dort meldest du dich vom Sofa aus an: Menü (SELECT + START eine Sekunde) → „Tasten senden“ → Enter, danach Menü → „Text
  eingeben“ → PIN → „Senden und Enter“. Danach verlässt du den Stream und startest das Spiel.
- **Dabei lässt sich auch der Desktop nicht starten:** Dann gehört in Sunshine ein Befehl zu ihm, zum Beispiel für den Bildschirm. Den
  kann der PC erst nach der Anmeldung ausführen. Lege dir in Sunshine unter „Anwendungen“ einen zweiten Eintrag an, zum Beispiel
  „Anmelden“: Schalte bei ihm „Globale Vorbereitungsbefehle“ aus und lass alle Befehle leer. Den startest du zum Anmelden statt des
  Desktops.
