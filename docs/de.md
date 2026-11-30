# TerraMaster NAS

Überwachen Sie Ihr TerraMaster-NAS aus Gladys: CPU- und Speicherauslastung, Temperaturen, Lüfter, Zustand der Laufwerke und Belegung der Volumes. Die Integration spricht mit dem NAS im Heimnetz, über dieselbe Weboberfläche wie TOS: keine Cloud, kein TerraMaster-Konto. Sie orientiert sich an der Home-Assistant-Integration „TerraMaster NAS“.

## Voraussetzungen

- Ein TerraMaster-NAS mit **TOS 6 oder TOS 7**, von Gladys aus im lokalen Netz erreichbar.
- Ein TOS-Konto. Jedes Konto liest die Sensoren; den Lüftermodus ändert nur ein **Administrator**-Konto.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store der externen Integrationen.
2. Suchen Sie **TerraMaster NAS** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

Öffnen Sie den Reiter **Konfiguration** der Integration:

- **NAS-Adresse**: die IP-Adresse oder der Hostname, mit dem Sie TOS im Browser öffnen (z. B. `192.168.1.50`).
- **Port der TOS-Oberfläche**: `8181`, außer Sie haben ihn in TOS geändert (HTTP-Port).
- **TOS-Benutzer** und **Passwort**: ein TOS-Konto. Das Passwort bleibt in Gladys und wird nie in die Logs geschrieben.
- **Aktualisierungsintervall**: wie oft das NAS gelesen wird, in Sekunden (standardmäßig 60, mindestens 30).
- **Überhitzungsschutz** und **Überhitzungsschwelle der Laufwerke**: Steht der Lüfter in einem manuellen Modus und erreicht das heißeste Laufwerk die Schwelle (standardmäßig 55 °C), schaltet die Integration den Lüfter auf Automatik zurück, wie die Home-Assistant-Integration.
- **Volume fast voll ab**: die Belegung (%), die den Auslöser „Volume fast voll“ auslöst (standardmäßig 90 %).

Speichern Sie und klicken Sie dann auf **Verbindung testen**: Die Integration meldet sich an und zeigt das Modell des NAS.

## Geräte

Öffnen Sie den Reiter **Erkennung** und fügen Sie die Geräte hinzu:

- **Das NAS**: CPU-Last, Speicherauslastung, CPU-Temperatur, Systemtemperatur, Temperatur des heißesten Laufwerks, Lüfterdrehzahl (U/min), **Lüftermodus** (automatisch, niedrig, mittel, volle Leistung — aus Gladys steuerbar), Betriebszeit (Tage) und TOS-Version.
- **Ein Gerät pro Laufwerk**: Temperatur, Problem (an, wenn TOS das Laufwerk als fehlerhaft meldet) und Betriebsstunden.
- **Ein Gerät pro Volume**: Belegung (%), belegter und freier Speicher (GB).

Ein Laufwerk wird über seine Seriennummer erkannt: In einen anderen Schacht versetzt, behält es seinen Verlauf.

## Szenen und Dashboards

Szenen-Auslöser:

- **Laufwerksproblem**: TOS meldet ein Problem an einem zuvor fehlerfreien Laufwerk (Variablen: Laufwerk, Modell, TOS-Statuscode).
- **Laufwerk überhitzt**: Ein Laufwerk erreicht die Überhitzungsschwelle (Variablen: Laufwerk, Temperatur, Schwelle). Er löst erst wieder aus, nachdem das Laufwerk um 3 °C abgekühlt ist.
- **Volume fast voll**: Ein Volume überschreitet die konfigurierte Belegung (Variablen: Volume, Belegung, freier Speicher).
- **NAS nicht erreichbar** / **NAS wieder erreichbar**: Das NAS antwortet nicht mehr (zwei fehlgeschlagene Lesungen in Folge) und antwortet dann wieder.

Jeder Auslöser kann auf ein Gerät gefiltert werden.

Szenen-Aktionen:

- **Lüftermodus des NAS setzen**: automatisch, niedrig, mittel oder volle Leistung (Administratorkonto).
- **NAS jetzt lesen**: aktualisiert alle Werte und gibt den folgenden Aktionen eine Übersicht: NAS erreichbar, fehlerhafte Laufwerke, CPU- und Speicherlast, heißestes Laufwerk, vollstes Volume, Lüftermodus.

Dashboard-Widget **TerraMaster-NAS**: Live-Kacheln für CPU, Speicher, CPU-Temperatur und das heißeste Laufwerk, eine Statusliste (Verbindung, Lüfter, Laufwerke, Volumes, TOS-Version) und Knöpfe, um das NAS zu aktualisieren und den Lüfter auf Automatik oder volle Leistung zu stellen.

## Fehlerbehebung

- **„Das NAS antwortet nicht“**: Prüfen Sie Adresse und Port und ob sich die TOS-Weboberfläche von einem Computer im selben Netz öffnen lässt.
- **„Das NAS hat Benutzer oder Passwort abgelehnt“**: Prüfen Sie das Konto in TOS.
- **Der Lüftermodus ändert sich nicht**: Das Konto ist kein Administrator.
- TOS hat keine öffentliche API: Die Integration spricht das Protokoll der TOS-Weboberfläche, das ein Firmware-Update ändern kann. Melden Sie es in einem Issue, wenn Werte nach einem TOS-Update nicht mehr aktualisiert werden.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Forum der Gladys-Community](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/prohand/gladys-terramaster-nas/issues).
