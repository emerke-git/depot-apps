#!/bin/bash
# Richtet den Depot-Server auf einem frischen Raspberry Pi OS (Lite, 64-bit) ein.
# Aufruf auf dem Pi:  curl -fsSL https://raw.githubusercontent.com/emerke-git/depot-apps/main/server/installieren.sh | sudo bash
# Kann gefahrlos mehrfach laufen.
set -euo pipefail
REPO=https://github.com/emerke-git/depot-apps
ZIEL=/opt/depot-apps
[ "$(id -u)" = 0 ] || { echo "Bitte mit sudo starten."; exit 1; }

echo "== Pakete (Node.js, Git, automatische Sicherheitsupdates)"
apt-get update -q
apt-get install -y -q nodejs git unattended-upgrades polkitd
node -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' || { echo "Node.js 18 oder neuer nötig."; exit 1; }

echo "== Code nach $ZIEL"
if [ -d "$ZIEL/.git" ]; then git -C "$ZIEL" fetch -q origin main && git -C "$ZIEL" reset -q --hard origin/main; else git clone -q "$REPO" "$ZIEL"; fi

echo "== Benutzer und Datenordner"
id depot >/dev/null 2>&1 || useradd --system --home /srv/depot --shell /usr/sbin/nologin depot
install -d -o depot -g depot -m 700 /srv/depot /srv/depot/daten
install -d -o root -g depot -m 750 /etc/depot
[ -f /etc/depot/konfig.json ] || install -o root -g depot -m 640 "$ZIEL/server/konfig.beispiel.json" /etc/depot/konfig.json

echo "== Tailscale (privates Netz, HTTPS)"
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh
tailscale status >/dev/null 2>&1 || { echo "Gleich erscheint ein Link: im Browser öffnen und mit deinem Tailscale-Konto bestätigen."; tailscale up --hostname=depot; }
tailscale serve --bg 8080
NAME=$(tailscale status --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).Self.DNSName.replace(/\.$/,"")))')
node -e 'const f="/etc/depot/konfig.json",fs=require("fs"),k=JSON.parse(fs.readFileSync(f));k.adresse="https://'"$NAME"'";fs.writeFileSync(f,JSON.stringify(k,null,2)+"\n")'

echo "== Erlaubnis zum Herunterfahren für den Dienst (Knopf auf der Pi-Seite)"
cat > /etc/polkit-1/rules.d/50-depot-herunterfahren.rules <<'REGEL'
polkit.addRule(function (action, subject) {
  if (subject.user == "depot" && (action.id == "org.freedesktop.login1.power-off" || action.id == "org.freedesktop.login1.power-off-multiple-sessions")) return polkit.Result.YES;
});
REGEL

echo "== Dienst starten"
install -m 644 "$ZIEL/server/depot.service" /etc/systemd/system/depot.service
systemctl daemon-reload
systemctl enable --now depot
systemctl restart depot

echo
echo "Fertig. Apps:                 https://$NAME/"
echo "Pi-Seite (Parqet, Ausschalten): https://$NAME/pi/"
echo "Callback-Adresse für Parqet:  https://$NAME/parqet/rueckkehr"
echo "Noch eintragen in /etc/depot/konfig.json: parqet.clientId und trading.depot, dann: sudo systemctl restart depot"
