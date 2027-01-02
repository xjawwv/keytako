#!/usr/bin/env bash
set -Eeuo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if (( $# > 1 )) || [[ ${1:-} != '' && $1 != --init-signing ]]; then
  echo 'Penggunaan: bash setup.sh [--init-signing]' >&2
  exit 1
fi

if [[ $EUID -eq 0 ]]; then SUDO=; else SUDO=sudo; fi
if [[ ! -f /etc/lsb-release ]] || ! command -v apt-get >/dev/null 2>&1; then
  echo 'Script ini ditujukan untuk Ubuntu.' >&2
  exit 1
fi

if [[ -f .env && ! -f .env.signing && ${1:-} != --init-signing ]]; then
  echo 'Upgrade dihentikan: .env.signing tidak ditemukan. Pulihkan file yang cocok dengan public key EXE.' >&2
  echo 'Hanya untuk membuat pasangan kunci baru dan build ulang EXE: bash setup.sh --init-signing' >&2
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
if [[ -f .env.signing ]]; then chmod 600 .env.signing; fi
if command -v node >/dev/null && node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 18 ? 1 : 0)'; then
  public_key=$(node scripts/signing-key.mjs)
else
  public_key=$($SUDO docker run --rm --network none --user "$(id -u):$(id -g)" \
    --mount "type=bind,src=$PWD,dst=/app" -w /app node:22-alpine node scripts/signing-key.mjs)
fi
[[ $public_key =~ ^[a-f0-9]{64}$ ]] || { echo 'Public key Ed25519 tidak valid.' >&2; exit 1; }
printf 'Public key Ed25519: %s\n' "$public_key"
echo 'Pastikan PUBLIC_KEY di src/license.rs cocok. Simpan backup .env.signing secara aman; jangan sertakan dalam distribusi EXE.'

if [[ ! -f .env ]]; then
  if ! command -v openssl >/dev/null; then $SUDO apt-get install -y openssl; fi
  (
    umask 077
    db_password=$(openssl rand -hex 24)
    admin_password=$(openssl rand -hex 24)
    printf 'POSTGRES_PASSWORD=%s\nADMIN_PASSWORD=%s\nKEYTAKO_PORT=3291\n' \
      "$db_password" "$admin_password" > .env
  )
  echo 'File .env dibuat. Simpan ADMIN_PASSWORD untuk login.'
fi

chmod 600 .env
$SUDO docker compose config --quiet
$SUDO docker compose up -d --build --wait
echo 'Website berjalan di localhost pada port yang ditentukan KEYTAKO_PORT di .env (default 3291).'
echo 'Tambahkan reverse_proxy 127.0.0.1:3291 pada site block Caddy Anda.'
