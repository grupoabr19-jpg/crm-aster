#!/usr/bin/env bash
set -euo pipefail
chmod 0700 /opt/abr-crm-aster/crm-backup.sh /opt/abr-crm-aster/crm-healthcheck.sh
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-aster.service /etc/systemd/system/abr-crm-aster.service
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-backup.service /etc/systemd/system/abr-crm-backup.service
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-backup.timer /etc/systemd/system/abr-crm-backup.timer
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-healthcheck.service /etc/systemd/system/abr-crm-healthcheck.service
sudo -n install -m 0644 /opt/abr-crm-aster/abr-crm-healthcheck.timer /etc/systemd/system/abr-crm-healthcheck.timer
sudo -n systemctl daemon-reload
sudo -n systemctl enable abr-crm-backup.timer abr-crm-healthcheck.timer
systemctl is-enabled abr-crm-backup.timer abr-crm-healthcheck.timer
