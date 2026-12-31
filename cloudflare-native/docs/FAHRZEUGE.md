# Fahrzeugreservierungen

In FireTime unter **Mehr → Fahrzeuge**. Die Mitarbeiter wählen Fahrzeug, Name,
Datum und Uhrzeit für Beginn und Ende. Beide Datumsfelder sind immer sichtbar;
bei mehrtägiger Buchung wird das Rückgabedatum im Feld „Datum bis“ eingetragen.

## Einmalige Einrichtung durch den Firmenadmin

1. Das Firmenkonto unter Firmenprofil → Bereitschaft – Hauptkalender verbinden. Das verbundene
   Konto braucht Schreibzugriff auf den bestehenden Fahrzeugkalender.
2. Unter Fahrzeuge → Fahrzeuge & Kalender einrichten die Vorgaben prüfen.
   Bei BSB3100 sind die vom Betreiber angegebene Kalender-ID und Skoda, Cupra,
   Bus, Crafter, Reno 4 und Reno 5 vorbelegt.
3. „Kalender prüfen & Fahrzeuge speichern“ wählen. Es werden keine bestehenden
   Google-Termine verändert und keine Testreservierungen angelegt.

Bestehende Titel werden anhand ganzer Fahrzeugnamen und zusätzlicher Bezeichnungen
zugeordnet, beispielsweise Kennzeichen. Zusätzliche Begriffe mit `|` trennen.
Ein nicht zuordenbarer Termin sperrt vorsichtshalber alle Fahrzeuge für seinen
Zeitraum. Die konkrete Zuordnung bleibt im Kalender bzw. in den Bezeichnungen
des Firmenadmins zu klären. Der Kalender muss nicht öffentlich freigegeben werden.

## Buchungen und Rechte

Google ist die Quelle für die tatsächlichen Termine. Monatsansicht und „Aktualisieren“
lesen den Kalender erneut. Serientermine werden als einzelne Vorkommen gelesen,
ganztägige Reservierungen und exklusive Endzeiten werden berücksichtigt.
Eingaben und Anzeigen verwenden Europe/Vienna.

Mitarbeiter buchen nur für sich und stornieren nur ihre eigenen FireTime-Buchungen.
Der Firmenadmin kann auch für aktive Mitarbeiter derselben Firma buchen und deren
FireTime-Buchungen stornieren. Alte Google-Einträge bleiben in FireTime lesbar und
werden weiterhin in Google bearbeitet.

FireTime schützt eigene parallele Buchungen mit einer atomaren D1-Zeitraumsperre.
Vor und nach dem Eintragen wird Google auf Überschneidungen geprüft. Eine während
des Eintragens erkannte externe Kollision nimmt nur die gerade erstellte
FireTime-Buchung zurück. Google Calendar bietet keine atomare Sperre über alle
externen Kalenderprogramme hinweg; spätere manuelle Überschneidungen in Google
können deshalb weiterhin entstehen.

Die Reservierung erhält eine dauerhafte Anfrage- und Google-Termin-ID. Eine unklare
Google-Antwort bleibt „Wird geprüft“ und hält den Zeitraum gesperrt. „Status prüfen“
setzt dieselbe Anfrage fort. Nur eine bestätigte Google-Antwort wird als „Reserviert“
angezeigt. Stornierungen prüfen Eigentum und die aktuelle Google-Version (ETag).
Es werden keine Teilnehmer eingeladen oder E-Mails versendet.

Die Tabellen aus `0003_vehicles.sql` werden beim ersten berechtigten Aufruf
idempotent angelegt; bei einer neuen Instanz sind sie im Initialschema enthalten.
Sie sind von den Lohn-, Urlaubs- und Zeiterfassungsdaten getrennt.

## Fahrzeuge sperren

Firmenadmin und Systemadmin können auf der Fahrzeugkarte „Fahrzeug sperren“
wählen. Die Abfrage bietet „Sofort sperren“ (bis zur manuellen Freigabe) oder
„Zeitraum festlegen“ mit Datum und Uhrzeit für Beginn und Ende sowie optionalem
Grund. „Freigeben“ hebt die Sperre auf, „Sperre ändern“ öffnet die Abfrage erneut.
Je Fahrzeug wird eine Sperre gespeichert; eine Änderung ersetzt den bisherigen
Zeitraum. Geplante und aktive Sperren stehen mit Zeitraum auf der Fahrzeugkarte.
Die Prüfung erfolgt anhand der Reservierungsgrenzen, Beginn inklusive und Ende
exklusive. Buchungen vor und nach einer zeitlichen Sperre sind möglich; jede
Überlappung wird verhindert. Nach Ablauf ist das Fahrzeug automatisch wieder
buchbar. Dazu ist kein Cronlauf erforderlich. Bereits geöffnete Fahrzeugkarten
werden an den Sperrgrenzen aktualisiert, ohne das Buchungsformular neu aufzubauen.
Sofort gesperrte Fahrzeuge fehlen in der Buchungsauswahl; bei zeitlichen Sperren
bleibt die Auswahl für Buchungen außerhalb des gesperrten Zeitraums möglich. Der Server prüft die Sperre beim Anlegen und erneut vor dem
Google-Schreibzugriff sowie vor der Bestätigung. Kommt die Sperre während des
Eintragens hinzu, wird nur die noch unbestätigte eigene Buchung zurückgenommen.
Bestehende bestätigte Reservierungen bleiben erhalten und können wie bisher
separat storniert werden. Die Sperre gilt für neue Buchungen über FireTime;
direkte Änderungen in Google Calendar werden dadurch nicht gesperrt.

## Bereitschaftskalender

Der Firmen-Hauptkalender für Bereitschaftsdienste steht unter
**Mehr → Firmenprofil → Bereitschaft – Hauptkalender**. Persönliche Kalender
ordnet der Firmenadmin unter **Mehr → Mitarbeiter → Kalender** zu; derselbe
Bereich erscheint beim Bearbeiten eines Mitarbeiters. Beide verwenden das
verbundene Firmenkonto und prüfen dessen Schreibzugriff vor dem Speichern.
Der Fahrzeugkalender wird davon unabhängig unter Fahrzeuge eingerichtet.
