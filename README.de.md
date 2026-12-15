# Yuvomi Modul: Schule (`school`)

[English](README.md) | **Deutsch**

Ein Drittanbieter-Modul für [Yuvomi](https://github.com/yuvomi) (Version 1), das den Schulalltag pro Kind bündelt: **wochenbasierte & A/B-Stundenpläne**, **einmalige Stundenplan-Änderungen mit Erinnerungen**, **Ferien-Banner**, **Notenübersicht (Klassenarbeiten & Zeugnisse)**, **Schul-Dokumente mit Eltern-Aufgaben** sowie zwei **Dashboard-Widgets**.

Das Modul läuft vollständig im Browser gegen Yuvomis bestehende REST-APIs (`schedule`, `calendar`, `documents`, `tasks`, `reminders`) und benötigt **kein eigenes Backend** und keinen zusätzlichen Container. Enthält vollständige Übersetzungen auf **Deutsch** und **Englisch** (`locales/de.json`, `locales/en.json`).

## Funktionsumfang

- **Wochenbasierte Stundenpläne (Mo–Fr) & A/B-Wochen pro Kind & Halbjahr**
  - Wochenweises Blättern und voll kompatibel mit Yuvomis Schichtplan.
  - Mehrere Stundenpläne pro Kind nach Schuljahr und Halbjahr (`1. Halbjahr` / `2. Halbjahr`) inkl. einsehbarer/editierbarer Gültigkeit (`Gültig ab` / `Gültig bis`).
  - Beim Anlegen eines neuen Halbjahres oder für ein weiteres Kind wählst du zwischen: **komplettem Plan als Vorlage**, **leerem Plan mit Zeiten & Pausen der Vorlage** oder **komplett neuem Stundenplan**. Neue Pläne sind standardmäßig für den Haushalt freigegeben (optional lässt sich **„Als Entwurf speichern“** aktivieren).
  - Schnelles Eintragen: Beim Klick auf ein freies Feld im Bearbeiten-Modus erscheinen alle vorhandenen Fächer des Kindes aus dem aktuellen Halbjahr als Schnellwahl-Chips (oder du gibst ein neues Fach ein).
  - **Individuelle Fach ↔ Lehrkraft-Zuordnung pro Kind:** Einmal zugeordnete Lehrkräfte werden bei weiteren Eintragungen desselben Fachs automatisch vorbelegt (pro Stunde überschreibbar). Änderungen an Lehrkraft oder Raum fragen nach, ob sie für alle übrigen Stunden dieses Fachs übernommen werden sollen.
  - Im Bearbeiten-Modus wählst du, ob Änderungen für **Alle Wochen (auch vergangene)** *(Standard)* oder **Ab dieser Woche** gelten.
  - Einheitliche **Fächerfarben** über alle Kinder hinweg (20 Farben, im Admin-Panel anpassbar) sowie sauberer Zeilenumbruch (max. 1 Umbruch, bevorzugt nach `/`).
- **Einmalige Änderungen („Einmalig anders“) & globale Erinnerungen**
  - Bei ausgeschaltetem Bearbeiten-Modus öffnet ein Klick auf eine Stunde oder **Freistunde** den Dialog **Einmalig anders** für genau dieses Datum, ohne andere Wochen zu verändern.
  - Stunden lassen sich für diesen Tag auf **Entfällt** setzen (jederzeit wieder rückgängig machbar), in Fach/Lehrkraft/Raum ändern oder eine Freistunde einmalig belegen – voll synchron mit Yuvomis Schichtplan.
  - Optionale **globale Erinnerung**: Erstellt eine Yuvomi-Aufgabe samt verknüpfter Erinnerung für ausgewählte Haushaltsmitglieder.
  - Automatische Hinweise auf anstehende Änderungen direkt auf der Modulseite und im Dashboard-Widget **Schule heute** am geänderten Tag sowie bereits am Vortag.
- **Ferien & schulfreie Tage**
  - Liest Yuvomis OpenHolidays-Cache, sobald Land/Bundesland und Schulferien in den Yuvomi-Kalendereinstellungen aktiviert sind.
  - Zeigt über den Wochentagen ein Ferien-Banner, warnt bei einmaligen Änderungen an Ferientagen und zeigt Ferien direkt in den Dashboard-Widgets an.
- **Notenübersicht & Zeugnisse**
  - Übernimmt Fächer automatisch aus dem Stundenplan (in denselben Farben) und zeigt die jeweils **zugeordnete Lehrkraft** direkt am Fach an; unbenotete Fächer lassen sich jederzeit aus- und wieder einblenden.
  - Klassenarbeiten und Tests nach Schuljahr und Halbjahr gegliedert, inklusive Fach- und Gesamtdurchschnitt.
  - Halbjahres- und Jahreszeugnis.
  - Bidirektionales Umbenennen: Fragt jedes Mal nach, ob Umbenennungen zwischen Noten und Stundenplan (über alle Splits/Pläne des Kindes hinweg) synchronisiert werden sollen.
- **Dokumente & Eltern-Aufgaben**
  - Zeigt und verwaltet schulbezogene Dokumente pro Kind direkt aus Yuvomis Dokumenten-Modul (Upload, Vorschau, Download, Zuordnung bestehender Dateien).
  - Optional beim Hochladen oder aus der Vorschau: Erstellt direkt eine verknüpfte Aufgabe für die Eltern mit Rückgabedatum und angehängtem Elternbrief.
- **Dashboard-Widgets**
  - **Schule heute:** Effektiver Schulstart inkl. Stundennummer, Schulende, aktuelle/nächste Stunde, Ferien-Anzeige sowie Hinweise auf einmalige Änderungen heute und morgen.
  - **Stundenplan:** Tages- oder kompakte Wochenansicht direkt auf dem Dashboard inkl. A/B-Wochen, einmaligen Änderungen und Ferientagen.
- **Admin-Einstellungen**
  - Standardmäßig werden nur Kinder angezeigt; weitere Haushaltsmitglieder lassen sich per Schalter aktivieren.
  - Klappbare Fächerfarben-Verwaltung und haushaltsweite Standardzeiten.
  - **Restloses Aufräumen:** Eine Löschfunktion entfernt alle vom Schulmodul angelegten Einträge (Stundenpläne, Schul-Schichtarten, einmalige Overrides/Extras, Noten, Zeugnisse, Pausen, Lehrkraft-Zuordnungen, Farben, Einstellungen und ungenutzte Schul-Zusatzfelder) sauber aus dem Schichtplan-Modul, falls das Modul vollständig deinstalliert werden soll (Dokumente & Aufgaben bleiben erhalten).

## Installation & Update in Yuvomi

### Variante 1: Direkt über die Yuvomi-Weboberfläche (empfohlen)

1. Sicherstellen, dass in deiner Yuvomi-Konfiguration `MODULES_ALLOW_WEB_INSTALL=true` gesetzt ist.
2. In Yuvomi als Admin **Einstellungen → Module → Eigenes Modul hinzufügen** öffnen.
3. Im Reiter **Von GitHub** die Adresse dieses Repositories einfügen:
   ```text
   https://github.com/emdotdub/yuvomi-module-school
   ```
   *(Ohne Tag installiert Yuvomi automatisch das neueste GitHub-Release, z. B. `v1.0.1`.)*
4. Nach der Installation oder einem Update das Modul unter **Einstellungen → Module → Aktive Module** einmal einschalten (neu installierte bzw. aktualisierte Module starten aus Sicherheitsgründen deaktiviert).

### Variante 2: Manuell im `modules/`-Ordner

1. Den Ordner `modules/school/` aus diesem Repository in dein gemountetes Yuvomi-`modules/`-Verzeichnis kopieren, sodass `modules/school/module.json` entsteht.
2. Yuvomi erkennt das Modul zur Laufzeit ohne Container-Neubau.

## Erforderliche Yuvomi-Rechte

| Bereich | Genutzte API | Hinweis |
|---|---|---|
| Stundenplan, Noten & Einstellungen | `schedule` | Leserechte für Kinder; Schreibrechte für eigene Pläne bzw. **Admin-Rolle** für die Pläne anderer Haushaltsmitglieder (siehe Hinweis unten). |
| Schulferien & Feiertage | `calendar` | Optional – liest `/api/v1/calendar/holidays`. Land/Bundesland und Schulferien in den Yuvomi-Kalendereinstellungen aktivieren. |
| Schul-Dokumente | `documents` | Optional – ohne Zugriff auf `documents` bleibt der Tab gesperrt, Stundenplan & Noten funktionieren normal. |
| Aufgaben & globale Erinnerungen | `tasks`, `reminders` | Optional – Schalter erscheinen nur bei Schreibrechten auf `tasks`. |

> **Hinweis zu einem zweiten Elternteil ohne Admin-Rolle:** Yuvomis eingebaute `schedule`-API erlaubt Schreibzugriffe auf andere Haushaltsmitglieder (`user_id` eines Kindes) serverseitig ausschließlich Konten mit **Admin-Rolle** (reguläre Mitglieder dürfen nur ihren eigenen Plan bearbeiten). Ein zweites Elternteil ohne Admin-Rolle kann Stundenpläne, Noten und einmalige Änderungen der Kinder daher nur im Lesemodus sehen. Sollen beide Eltern Stundenpläne und Noten der Kinder pflegen können, benötigen beide Konten in Yuvomi die Admin-Rolle.

## Hinweis zum Core-Modul „Schichtplan“

Die Unterrichtszeiten, A/B-Pläne, einmaligen Änderungen und die drei Zusatzfelder (`Fach`, `Lehrkraft`, `Raum` bzw. `Subject`, `Teacher`, `Room`) werden nativ in Yuvomis `schedule`-Modul gespeichert, sodass Stundenpläne auch im Schichtplan und im Kalender-Overlay funktionieren. Fächerfarben, Konfiguration, Pausen, Lehrkraft-Zuordnungen, Ausnahme-Metadaten und Noten liegen getrennt in historischen Metadaten-Einträgen (`1990-01-01` ff.), sodass die Schichtarten-Auswahl im Schichtplan übersichtlich bleibt. Falls du das Modul später komplett entfernen möchtest, kannst du vor der Deinstallation unter **Einstellungen → Module → Schule** alle Einträge im Schichtplan restlos aufräumen.

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE).
