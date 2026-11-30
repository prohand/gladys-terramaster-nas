# TerraMaster NAS

Surveillez votre NAS TerraMaster depuis Gladys : charge du processeur et de la mémoire, températures, ventilateur, santé des disques et occupation des volumes. L'intégration parle au NAS sur le réseau de la maison, via la même interface web que TOS : pas de cloud, pas de compte TerraMaster. Elle reprend l'intégration « TerraMaster NAS » de Home Assistant.

## Prérequis

- Un NAS TerraMaster sous **TOS 6 ou TOS 7**, joignable depuis Gladys sur le réseau local.
- Un compte TOS. Tout compte lit les capteurs ; changer le mode du ventilateur demande un compte **administrateur**.

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **TerraMaster NAS** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l'intégration apparaît dans la liste.

## Configuration

Ouvrez l'onglet **Configuration** de l'intégration :

- **Adresse du NAS** : l'adresse IP ou le nom d'hôte qui ouvre TOS dans un navigateur (ex. `192.168.1.50`).
- **Port de l'interface TOS** : `8181`, sauf si vous l'avez changé dans TOS (port HTTP).
- **Utilisateur TOS** et **Mot de passe** : un compte TOS. Le mot de passe reste dans Gladys et n'est jamais écrit dans les logs.
- **Intervalle de rafraîchissement** : fréquence de lecture du NAS, en secondes (60 par défaut, 30 minimum).
- **Protection contre la surchauffe** et **Seuil de surchauffe des disques** : quand le ventilateur est dans un mode manuel et que le disque le plus chaud atteint le seuil (55 °C par défaut), l'intégration remet le ventilateur en automatique, comme l'intégration Home Assistant.
- **Volume presque plein à** : le taux d'occupation (%) qui déclenche « Volume presque plein » (90 % par défaut).

Enregistrez, puis cliquez sur **Tester la connexion** : l'intégration se connecte et affiche le modèle du NAS.

## Appareils

Ouvrez l'onglet **Découverte** et ajoutez les appareils :

- **Le NAS** : charge CPU, mémoire utilisée, température du CPU, température du système, température du disque le plus chaud, vitesse du ventilateur (tr/min), **mode du ventilateur** (automatique, bas, moyen, pleine vitesse — pilotable depuis Gladys), durée de fonctionnement (jours) et version de TOS.
- **Un appareil par disque** : température, problème (allumé quand TOS signale le disque en défaut) et heures de fonctionnement.
- **Un appareil par volume** : occupation (%), espace utilisé et espace libre (Go).

Un disque est identifié par son numéro de série : déplacé dans une autre baie, il garde son historique.

## Scènes et tableaux de bord

Déclencheurs de scène :

- **Problème de disque** : TOS signale un problème sur un disque qui était sain (variables : disque, modèle, code d'état TOS).
- **Disque en surchauffe** : un disque atteint le seuil de surchauffe (variables : disque, température, seuil). Il ne se redéclenche qu'après un refroidissement de 3 °C.
- **Volume presque plein** : un volume dépasse le taux d'occupation configuré (variables : volume, occupation, espace libre).
- **NAS injoignable** / **NAS de nouveau joignable** : le NAS ne répond plus (deux lectures ratées de suite), puis répond de nouveau.

Chaque déclencheur peut être filtré sur un appareil.

Actions de scène :

- **Régler le ventilateur du NAS** : automatique, bas, moyen ou pleine vitesse (compte administrateur).
- **Lire le NAS maintenant** : rafraîchit toutes les valeurs et donne un résumé aux actions suivantes : NAS joignable, disques en défaut, charge CPU et mémoire, disque le plus chaud, volume le plus plein, mode du ventilateur.

Widget de tableau de bord **NAS TerraMaster** : tuiles en direct pour le CPU, la mémoire, la température du CPU et le disque le plus chaud, une liste d'état (connexion, ventilateur, disques, volumes, version de TOS) et des boutons pour actualiser le NAS et passer le ventilateur en automatique ou à pleine vitesse.

## Dépannage

- **« Le NAS ne répond pas »** : vérifiez l'adresse et le port, et que l'interface web de TOS s'ouvre depuis un ordinateur du même réseau.
- **« Le NAS a refusé l'utilisateur ou le mot de passe »** : vérifiez le compte dans TOS.
- **Le mode du ventilateur ne change pas** : le compte n'est pas administrateur.
- TOS n'a pas d'API publique : l'intégration parle le protocole de l'interface web de TOS, qu'une mise à jour du firmware peut changer. Signalez-le dans une issue si des valeurs ne se mettent plus à jour après une mise à jour de TOS.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-terramaster-nas/issues).
