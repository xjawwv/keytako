#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $EUID -eq 0 ]]; then SUDO=; else SUDO=sudo; fi
if [[ ! -f /etc/lsb-release ]] || ! command -v apt-get >/dev/null 2>&1; then
  echo 'Script ini ditujukan untuk Ubuntu.' >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  $SUDO apt-get update
  $SUDO apt-get install -y ca-certificates curl openssl
  $SUDO install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/ubuntu/gpg" | $SUDO tee /etc/apt/keyrings/docker.asc >/dev/null
  $SUDO chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  arch=$(dpkg --print-architecture)
  codename=${UBUNTU_CODENAME:-$VERSION_CODENAME}
  echo "deb [arch=$arch signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $codename stable" | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
  $SUDO apt-get update
  $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

$SUDO systemctl enable --now docker
if [[ ! -f .env ]]; then
  umask 077
  printf 'POSTGRES_PASSWORD=%s\nADMIN_PASSWORD=%s\nKEYTAKO_PORT=3291\n' \
    "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" > .env
  echo 'File .env dibuat. Simpan ADMIN_PASSWORD untuk login.'
fi

if [[ $EUID -eq 0 ]]; then
  docker compose up -d --build
else
  $SUDO docker compose up -d --build
fi
echo 'Website berjalan di localhost pada port yang ditentukan KEYTAKO_PORT di .env (default 3291).'
echo 'Tambahkan reverse_proxy 127.0.0.1:3291 pada site block Caddy Anda.'
