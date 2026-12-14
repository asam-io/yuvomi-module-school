# Yuvomi Modul: Schule (`school`)

[English](README.md) | **Deutsch**

Ein Drittanbieter-Modul für [Yuvomi](https://github.com/yuvomi) (Manifest Version 1), das den Schulalltag pro Kind bündelt: **Stundenpläne pro Halbjahr**, **Notenübersicht (Klassenarbeiten & Zeugnisse)**, **Schul-Dokumente mit Eltern-Aufgaben** sowie zwei **Dashboard-Widgets**.

Das Modul läuft vollständig im Browser gegen Yuvomis bestehende REST-APIs (`schedule`, `documents`, `tasks`) und benötigt **kein eigenes Backend** und keinen zusätzlichen Container. Enthält vollständige Übersetzungen auf **Deutsch** und **Englisch** (`locales/de.json`, `locales/en.json`).

## Funktionsumfang

- **Stundenpläne (Mo–Fr) pro Kind & Halbjahr**
  - Mehrere Stundenpläne pro Kind nach Schuljahr und Halbjahr (`1. Halbjahr` / `2. Halbjahr`) mit direktem Umschalter.
  - Beim Anlegen eines neuen Halbjahres oder für ein weiteres Kind wählst du zwischen: **komplettem Plan als Vorlage**, **leerem Plan mit Zeiten & Pausen der Vorlage** oder **komplett neuem Stundenplan** (funktioniert sowohl vom eigenen Vor-Halbjahr als auch von einem anderen Kind).
  - Schnelles Eintragen: Beim Klick auf ein freies Feld erscheinen alle vorhandenen Fächer des Kindes aus dem aktuellen Halbjahr als Schnellwahl-Chips (oder du gibst ein neues Fach ein).
  - **Individuelle Fach ↔ Lehrkraft-Zuordnung pro Kind:** Einmal zugeordnete Lehrkräfte werden bei weiteren Eintragungen desselben Fachs automatisch vorbelegt (jederzeit überschreibbar). Änderungen an Lehrkraft oder Raum fragen nach, ob sie für alle anderen Stunden dieses Fachs übernommen werden sollen.
  - Standardmäßig im sicheren Lesemodus – ein direkter **Bearbeiten**-Schalter auf der Seite entsperrt Änderungen bei Bedarf.
  - Einheitliche **Fächerfarben** über alle Kinder hinweg (20 Farben, im Admin-Panel anpassbar) sowie sauberer Zeilenumbruch (max. 1 Umbruch, bevorzugt nach `/`).
- **Notenübersicht & Zeugnisse**
  - Übernimmt Fächer automatisch aus dem Stundenplan (in denselben Farben) und zeigt die jeweils **zugeordnete Lehrkraft** direkt am Fach an; unbenotete Fächer lassen sich jederzeit aus- und wieder einblenden.
  - Klassenarbeiten und Tests (`1+` bis `6`, `2-3`, `1,5`) nach Schuljahr und Halbjahr gegliedert, inklusive Fach- und Gesamtdurchschnitt.
  - Halbjahres- und Jahreszeugnis mit strikter Auswahl ganzer Noten (`1`–`6`).
  - Bidirektionales Umbenennen: Beim Umbenennen eines Fachs in der Notenübersicht fragt das Modul, ob es auch im Stundenplan geändert werden soll – und umgekehrt genauso.
- **Dokumente & Eltern-Aufgaben**
  - Zeigt und verwaltet schulbezogene Dokumente (`category=school`) pro Kind direkt aus Yuvomis Dokumenten-Modul (Upload, Vorschau, Download, Zuordnung bestehender Dateien).
  - Optional beim Hochladen oder aus der Vorschau: Erstellt direkt eine verknüpfte Aufgabe für die Eltern (`visibility: "assignees"`, `points: 0`) mit Rückgabedatum und angehängtem Elternbrief.
- **Dashboard-Widgets**
  - **Schule heute:** Schulstart inkl. Stundennummer (z. B. `1. Std.` / `2. Std.`), Schulende und aktuelle/nächste Stunde pro Kind.
  - **Stundenplan:** Tages- oder kompakte Wochenansicht direkt auf dem Dashboard.
- **Admin-Einstellungen & vollständige Aufräum-Funktion** (*Einstellungen → Module → Schule*)
  - Standardmäßig werden nur Kinder angezeigt; weitere Haushaltsmitglieder lassen sich per Schalter aktivieren.
  - Klappbare Fächerfarben-Verwaltung und haushaltsweite Standardzeiten.
  - **Restloses Aufräumen:** Eine zweifach bestätigte Löschfunktion entfernt alle vom Schulmodul angelegten Einträge (Stundenpläne, Schul-Schichtarten, Noten, Zeugnisse, Pausen, Lehrkraft-Zuordnungen, Farben, Einstellungen und ungenutzte Schul-Zusatzfelder) sauber aus dem Schichtplan-Modul, falls das Modul vollständig deinstalliert werden soll (Dokumente & Aufgaben bleiben erhalten).

## Installation in Yuvomi

### Variante 1: Direkt über die Yuvomi-Weboberfläche (empfohlen)

1. Sicherstellen, dass in deiner Yuvomi-Konfiguration `MODULES_ALLOW_WEB_INSTALL=true` gesetzt ist.
2. In Yuvomi als Admin **Einstellungen → Module → Eigenes Modul hinzufügen** öffnen.
3. Im Reiter **Von GitHub** die Adresse dieses Repositories einfügen:
   ```text
   https://github.com/emdotdub/yuvomi-module-school
   ```
   *(Ohne Tag installiert Yuvomi automatisch das neueste GitHub-Release, z. B. `v1.0.0`.)*
4. Nach der Installation das Modul unter **Einstellungen → Module → Aktive Module** einmal einschalten (neu installierte Module starten aus Sicherheitsgründen deaktiviert).

### Variante 2: Manuell im `modules/`-Ordner

1. Den Ordner `modules/school/` aus diesem Repository in dein gemountetes Yuvomi-`modules/`-Verzeichnis kopieren, sodass `modules/school/module.json` entsteht.
2. Yuvomi erkennt das Modul zur Laufzeit ohne Container-Neubau.

## Erforderliche Yuvomi-Rechte

| Bereich | Genutzte API | Hinweis |
|---|---|---|
| Stundenplan, Noten & Einstellungen | `schedule` | Mindestens Leserechte für Kinder; Schreibrechte für eigene Pläne bzw. Admin für alle Kinder. |
| Schul-Dokumente | `documents` | Optional – ohne Zugriff auf `documents` bleibt der Tab gesperrt, Stundenplan & Noten funktionieren normal. |
| Aufgaben für Elternbriefe | `tasks` | Optional – der Schalter erscheint nur bei Schreibrechten auf `tasks`. |

## Hinweis zum Core-Modul „Schichtplan“

Die Unterrichtszeiten und die drei Zusatzfelder (`Fach`, `Lehrkraft`, `Raum` bzw. `Subject`, `Teacher`, `Room`) werden in Yuvomis `schedule`-Modul gespeichert. Fächerfarben, Konfiguration, Pausen, Lehrkraft-Zuordnungen und Noten liegen getrennt in historischen Metadaten-Einträgen (`1990-01-01` ff.), sodass die Schichtarten-Auswahl im Schichtplan übersichtlich bleibt. Falls du das Modul später komplett entfernen möchtest, kannst du vor der Deinstallation unter **Einstellungen → Module → Schule** alle Einträge im Schichtplan restlos aufräumen.

## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE).
