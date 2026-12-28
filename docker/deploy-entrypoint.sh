#!/usr/bin/env bash
set -euo pipefail

CMD="${1:-deploy}"
RPC_URL="${RPC_URL:-https://api.devnet.solana.com}"
RUNTIME_DIR="${RUNTIME_DIR:-/workspace/.runtime}"
KEYS_DIR="${RUNTIME_DIR}/keys"
PAYER_KEY="${PAYER_KEYPAIR_PATH:-${KEYS_DIR}/payer-keypair.json}"
HOOK_KEY="${KEYS_DIR}/hook-program-keypair.json"
SO_PATH="/workspace/program/target/deploy/whitelisted_dbc_hook.so"

mkdir -p "${KEYS_DIR}"

export PAYER_KEYPAIR_PATH="${PAYER_KEY}" RUNTIME_DIR RPC_URL

# Creates the payer wallet if there is none and waits until it holds enough SOL.
# With --launch it checks the token settings first.
ensure_funded_payer() {
  (cd /workspace/scripts && npx ts-node src/cli/prepare-deployer.ts "$@")
}

case "${CMD}" in
  build-only)
    echo "[deployer] Compiling Pinocchio Token-2022 Transfer Hook (cargo-build-sbf)..."
    cd /workspace/program && cargo-build-sbf
    ls -lh "${SO_PATH}"
    ;;

  deploy)
    if [ "${SKIP_PROGRAM_DEPLOY:-false}" = "true" ]; then
      ensure_funded_payer 0.1 --launch
      echo "[deployer] SKIP_PROGRAM_DEPLOY=true — reusing HOOK_PROGRAM_ID=${HOOK_PROGRAM_ID:-5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX}"
    else
      ensure_funded_payer 0.35 --launch
      echo ""
      echo "[deployer] Step 1/3 — Compiling YOUR Pinocchio Transfer Hook..."
      cd /workspace/program && cargo-build-sbf
      ls -lh "${SO_PATH}"

      if [ ! -f "${HOOK_KEY}" ]; then
        solana-keygen new --no-bip39-passphrase -o "${HOOK_KEY}" --silent
      fi
      export HOOK_PROGRAM_ID="$(solana address -k "${HOOK_KEY}")"

      echo ""
      echo "[deployer] Step 2/3 — Deploying YOUR Transfer Hook to Solana Devnet..."
      echo "  Program ID : ${HOOK_PROGRAM_ID}"
      solana program deploy "${SO_PATH}" \
        --program-id "${HOOK_KEY}" \
        -k "${PAYER_KEY}" \
        -u "${RPC_URL}"
    fi

    echo ""
    echo "[deployer] Step 3/3 — Launching YOUR Whitelisted Meteora DBC Pool..."
    cd /workspace/scripts && npm run launch:devnet
    ;;

  graduate)
    ensure_funded_payer 0.7
    cd /workspace/scripts && npm run graduate:devnet
    ;;

  demo-e2e)
    ensure_funded_payer 0.35
    if [ -z "${HOOK_PROGRAM_ID:-}" ] && [ -f "${HOOK_KEY}" ]; then
      export HOOK_PROGRAM_ID="$(solana address -k "${HOOK_KEY}")"
    fi
    cd /workspace/scripts && npm run demo:e2e
    ;;

  *)
    echo "Usage: docker compose run --rm deployer [deploy | graduate | demo-e2e | build-only]"
    exit 1
    ;;
esac
