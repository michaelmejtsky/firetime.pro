# Qualifikationen und Brandschutzpass

Firmenadmin: **Mitarbeiter → Qualifikationen & Brandschutzpass**. Mitarbeiter wählen, letzte absolvierte Weiterbildung eintragen, vorhandene Ausbildungen anhaken und speichern. Die Frist beträgt gemäß FireTime-Vorgabe fünf Kalenderjahre. Ein Datum am 29. Februar endet in einem Nichtschaltjahr am 28. Februar. Ohne Datum wird keine Gültigkeit angenommen und keine Fristerinnerung erzeugt.

Die Übersicht zeigt alle Mitarbeiter, ihre Ausbildungen und den Passstatus. Der Filter zeigt z. B. alle Personen mit BMA-Kurs. Unter „Eigene Ausbildung hinzufügen“ kann der Firmenadmin weitere Bezeichnungen anlegen. Die fünf vorgegebenen Ausbildungen sind BMA, Sprinkler, Feuerlöscher, RWA und Not-/Sicherheitsbeleuchtung. Diese Haken dokumentieren die hinterlegten Ausbildungen; außer dem Brandschutzpass werden keine Ablaufintervalle angenommen.

Mitarbeiter sehen ihren eigenen Stand unter **Mein Konto → Qualifikationen & Brandschutzpass**. Die Pflege erfolgt ausschließlich durch Firmen-/Systemadmin. Daten und eigene Ausbildungsbezeichnungen sind pro Firma getrennt; Änderungen werden protokolliert.

Ab 18 Kalendermonaten vor Ablauf wird einmal pro Weiterbildung an den aktiven Mitarbeiter und alle aktiven Firmenadmins erinnert. Am Tag nach Ablauf folgt einmalig ein Überfälligkeitshinweis. Ist der Mitarbeiter selbst Firmenadmin, erhält er den jeweiligen Hinweis nur einmal pro Kanal. Ein neues Weiterbildungsdatum beginnt einen neuen Zyklus. Die regelmäßige Worker-Automatik prüft alle fünf Minuten. E-Mail und Push werden unabhängig vorgemerkt; Push benötigt ein registriertes Gerät und E-Mail eine gültige zentrale Mailverbindung. Vormerken bestätigt keinen Eingang. Vorübergehende Zustellfehler werden über die bestehende Outbox wiederholt. Endgültige Fehler bleiben im Zustellstatus stehen; eine unklare Providerantwort wird nicht stillschweigend erneut versendet. Ist ein Kanal nicht eingerichtet, kann er beim nächsten Lauf erneut vorgemerkt werden.

Bei **Aufgaben → Aufgabe erstellen → Benötigte Qualifikation** können geeignete Mitarbeiter gefiltert werden. Der Server prüft bei der Zuordnung erneut die hinterlegte Qualifikation. „Gültiger Brandschutzpass“ erlaubt auch den gelben Status innerhalb der noch laufenden Gültigkeit, sperrt aber abgelaufene/fehlende Daten. Aufgaben ohne Qualifikationsfilter bleiben allgemein zuordenbar.

Für die neuen Daten werden drei logische Tabellen innerhalb der bestehenden D1-Records-Struktur genutzt. Kein manueller SQL-Import und keine zusätzlichen Google-Berechtigungen erforderlich.
