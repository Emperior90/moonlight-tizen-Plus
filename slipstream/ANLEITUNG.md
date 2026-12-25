# Slipstream: Kurzanleitung

Slipstream holt deine PC-Spiele auf den Fernseher. Die App steht neben Moonlight Plus und teilt nichts mit ihr. Du kannst also
jederzeit zurück.

**Bisher lief sie nur auf einem Prüfstand und noch auf keinem Fernseher.** Der erste Test bei dir zeigt, was noch angepasst
werden muss. Er steht unten in Abschnitt 6.

## 1. Installieren

1. Ist Moonlight Plus schon auf dem Fernseher, ist der Entwicklermodus an. Sonst: Apps → App-Einstellungen öffnen, auf der
   Fernbedienung 1 2 3 4 5 drücken, den Entwicklermodus einschalten und die Adresse deines PCs eintragen. Danach die
   Einschalttaste halten, bis der Fernseher neu startet. Kurz drücken reicht nicht.
2. Am PC in Apps2Samsung die Datei `Slipstream-1.0.0.wgt` wählen („Install a file…“ oder „Custom WGT File“) und installieren.
3. Hast du die App schon unter ihrem ersten Namen „Mondschein“ installiert, lösche diese am Fernseher. Für ihn sind das zwei
   verschiedene Apps. Kopple den PC in Slipstream neu.

**Update:** Nimm „Install over installed version“, dann bleiben Einstellungen und Kopplung. Fragt das Programm, ob es die
installierte App entfernen darf, sag erst Nein: Dabei gehen beide verloren.

| Meldung | Was hilft |
|---|---|
| `[118, -12]`, `[118, -11]`, `[118012]` | Die App ist mit einem anderen Zertifikat installiert: am Fernseher löschen, neu installieren |
| dasselbe mit „not valid yet“ oder „expired“ | Uhr des Fernsehers prüfen, sonst ein neues Zertifikat erstellen |
| `[118, -22]` | Rest einer alten Installation: die App am Fernseher löschen |
| `[116]` | Kein Platz: andere Apps löschen |
| andere Meldung | fotografieren und mir schicken |

## 2. Zum ersten Mal starten

1. Die App sucht deinen PC. Wähle ihn aus, oder gib seine Adresse selbst ein.
2. Sie zeigt vier Zahlen. Öffne am PC `https://localhost:47990`, klicke auf „PIN“, tippe sie ein und gib dem Fernseher einen Namen.
3. Wähle mit links und rechts ein Spiel und drücke OK. Mit runter kommst du zum PC, zum Ausschalten und zu den Einstellungen.

Danach merkt sich die App den PC. Ist er aus, weckt sie ihn. Dafür muss am PC Wake-on-LAN an sein.

## 3. Bild

Voreingestellt sind 4K, 60 Bilder pro Sekunde, 150 Mbit/s und HDR mit AV1 und 10 Bit. Für HDR muss auch der Bildschirm am PC auf
HDR stehen. Schalte am Fernseher den Spielemodus ein, wenn er es nicht von selbst tut.

- **HEVC** ist fast so gut wie AV1. Nimm es, falls AV1 am Fernseher Fehler zeigt.
- **H.264** kann kein HDR und keine 10 Bit, und bei 60 Bildern geht es nur bis 1440p. Es ist die Notlösung.
- Die Datenmenge kannst du im Spiel ändern: Menü → „Bild und Ton“. Das Bild ist dabei kurz weg, das Spiel läuft weiter.

## 4. Ton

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

- **5.1 und 7.1** sind eingebaut. Besitzer ähnlicher Samsung-Fernseher berichten aber, dass ihr Gerät daraus Stereo macht und dabei
  Teile verloren gehen. Darum prüft die App das mit dir: Ein Lautsprecher nach dem anderen rauscht, und du sagst, was du hörst.
  Stelle die Soundbar dafür auf „Standard“ und Q-Symphony aus.
- **Raumklang in Stereo** versteckt die hinteren Kanäle im Stereoton. Die Soundbar kann sie im Modus „Surround“ wieder
  herausholen. Ob deine das tut, zeigt derselbe Test.
- **3D-Klang für Kopfhörer:** Stereo lassen und am PC beim Gerät „Steam Streaming Speakers“ den Raumklang einschalten. Für die
  Soundbar wieder aus.
- **Dolby Atmos** geht auf diesem Weg nicht: Der PC schickt fertige Kanäle und keine einzelnen Klänge. Dafür braucht es ein
  HDMI-Kabel vom PC zur Soundbar.

## 5. Im Spiel

| Drücken | Was passiert |
|---|---|
| SELECT + START eine Sekunde, oder „Zurück“ auf der Fernbedienung | Menü |
| SELECT + START + L1 + R1 | Stream verlassen, das Spiel läuft weiter |
| SELECT + L1 + R1 + X, oder die gelbe Taste | Zahlen im Bild |

- Über das Menü schaltest du auch den PC aus. Das Spiel endet zuerst, und nach 1,5 Minuten geht der PC aus. So lange hat er Zeit,
  seinen Bildschirm zurückzustellen.
- Reißt das WLAN kurz ab, verbindet sich die App von selbst wieder.
- Gehst du kurz zu einer anderen App, bringt dich Slipstream danach zurück ins Spiel.

## 6. Der erste Test

Bitte in dieser Reihenfolge. Bei einem Fehler hilft mir ein Foto von **Einstellungen → Diagnose → Protokoll zeigen**. Mit hoch und
runter blätterst du darin. Klappt schon das Koppeln nicht, führt auf der ersten Seite der Knopf **Diagnose** dorthin.

1. **Einstellungen → Diagnose → „Fernseher prüfen“.** Warte, bis „Fertig“ dasteht, und fotografiere das Ergebnis.
2. **Fünf Minuten spielen**, ohne etwas umzustellen. Stimmen Bild, Controller und Vibration? Kommt der Ton gleichzeitig mit dem
   Bild? Fotografiere danach **Einstellungen → Letztes Spiel** und das Protokoll, auch wenn alles klappt.
3. **HDR:** Zeigt der Fernseher HDR an, und sehen dunkle und helle Stellen so aus wie bei Moonlight Plus? Wenn nicht: Einstellungen →
   Erweitert → „Helligkeitsdaten des PC-Bildschirms mitsenden“ einschalten und nochmal schauen.
4. **Home-Taste** drücken, zehn Sekunden warten, die App wieder öffnen. Bist du zurück im Spiel?
5. **Eine halbe Stunde spielen.** Danach wieder „Letztes Spiel“ fotografieren.
6. **Reserve beim Ton:** je zehn Minuten mit 15, 25 und 40 ms (Einstellungen → Erweitert). Fotografiere **nach jedem Mal** „Letztes
   Spiel“, denn das nächste Spiel überschreibt die Zahlen.
7. **Lautsprecher-Test:** Einstellungen → Ton → 5.1 wählen.

Zeigt Schritt 2 kein Bild, oder stürzt die App ab: **erst das Protokoll fotografieren**, dann einmal HEVC probieren und noch einmal
fotografieren.
