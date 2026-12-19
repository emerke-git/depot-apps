#!/bin/bash
# Holt die neueste Version der Apps und des Servers aus GitHub und startet den Dienst neu.
# Aufruf auf dem Pi: sudo /opt/depot-apps/server/aktualisieren.sh
set -euo pipefail
# Programmdateien genau auf den Stand von GitHub bringen (Daten liegen außerhalb, unter /etc/depot und der Ablage).
git -C /opt/depot-apps fetch -q origin main
git -C /opt/depot-apps reset -q --hard origin/main
install -m 644 /opt/depot-apps/server/depot.service /etc/systemd/system/depot.service
systemctl daemon-reload
systemctl restart depot
echo "Aktualisiert auf $(git -C /opt/depot-apps log -1 --format='%h %s')"
